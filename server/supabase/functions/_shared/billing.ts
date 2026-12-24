// Billing: Telegram Stars invoices, payment activation, trials, referral rewards.
// Click / Payme handlers live in functions/pay-click and functions/pay-payme (Block 4).
import { track } from "./track.ts";
import { db, must, type UserRow } from "./db.ts";
import { HttpError } from "./http.ts";
import { tg } from "./telegram.ts";
import { adminChatIds } from "./admin.ts";
import { onVipStart } from "./coach.ts";

export interface Plan {
  id: string;
  title_uz: string;
  title_ru: string;
  period_days: number;
  price_uzs: number;
  price_stars: number;
  is_recurring_stars: boolean;
}

export const TRIAL_DAYS_DEFAULT = 3;
export const REFERRAL_REWARD_DAYS = 7;

export async function getPlan(id: string): Promise<Plan> {
  const plan = must(await db().from("subscription_plans").select("*").eq("id", id).eq("is_active", true).maybeSingle(), "plan") as
    | Plan
    | null;
  if (!plan) throw new HttpError(404, "plan_not_found");
  return plan;
}

/** Payload format inside Telegram invoices: "sp1:<planId>:<userId>" */
export const buildPayload = (planId: string, userId: string) => `sp1:${planId}:${userId}`;
export function parsePayload(p: string): { planId: string; userId: string } | null {
  const m = /^sp1:([a-z_]+):([0-9a-f-]{36})$/.exec(p);
  return m ? { planId: m[1], userId: m[2] } : null;
}

/** Creates a Telegram Stars invoice link (monthly = native Stars subscription). */
export async function createStarsInvoiceLink(user: UserRow, planId: string): Promise<string> {
  const plan = await getPlan(planId);
  const title = user.lang === "ru" ? plan.title_ru : plan.title_uz;
  const description = user.lang === "ru"
    ? "Все программы, дневник питания с узбекской кухней, закрытые челленджи."
    : "Barcha dasturlar, oʻzbek taomlari bilan ovqat kundaligi, yopiq challenjlar.";
  const body: Record<string, unknown> = {
    title,
    description,
    payload: buildPayload(plan.id, user.id),
    currency: "XTR",
    prices: [{ label: title, amount: plan.price_stars }],
  };
  if (plan.is_recurring_stars) body.subscription_period = 2592000; // 30 days — the only period Telegram allows
  return await tg<string>("createInvoiceLink", body);
}

/**
 * Activates premium after a successful payment. Idempotent: the unique index
 * on (provider, provider_tx_id) makes repeated webhook deliveries harmless.
 * Returns the new premium end date, or null if this payment was already processed.
 */
export async function activatePayment(args: {
  userId: string;
  planId: string;
  provider: "stars" | "click" | "payme" | "manual";
  amount: number;
  currency: "XTR" | "UZS";
  txId: string;
  periodEnd?: string | null; // Stars subscriptions send subscription_expiration_date
  payload?: Record<string, unknown>;
}): Promise<string | null> {
  const sb = db();
  const plan = await getPlan(args.planId);
  const user = must(await sb.from("users").select("id, referrer_id, partner_id").eq("id", args.userId).single(), "pay.user") as {
    id: string;
    referrer_id: string | null;
    partner_id: string | null;
  };

  // Revenue split: trainer's share of net revenue (fees are not deducted yet: net = amount).
  let sharePct = 0;
  if (user.partner_id) {
    const pa = await sb.from("partners").select("share_pct").eq("id", user.partner_id).maybeSingle();
    sharePct = Number(pa.data?.share_pct ?? 0);
  }
  const net = args.amount;
  const trainerShare = Math.round(net * sharePct / 100);
  const ins = await sb.from("payments").insert({
    net_amount: net,
    trainer_share: trainerShare,
    platform_share: net - trainerShare,
    user_id: args.userId,
    plan_id: plan.id,
    provider: args.provider,
    status: "paid",
    amount: args.amount,
    currency: args.currency,
    provider_tx_id: args.txId,
    partner_id: user.partner_id,
    payload: args.payload ?? {},
    paid_at: new Date().toISOString(),
  }).select("id").single();
  if (ins.error?.code === "23505") return null; // duplicate webhook
  must(ins, "pay.insert");

  const { data: until, error } = await sb.rpc("grant_premium", {
    p_user: args.userId,
    p_plan: plan.id,
    p_provider: args.provider,
    p_days: plan.period_days,
    p_ref: args.txId,
    p_period_end: args.periodEnd ?? null,
  });
  if (error) throw new Error("grant_premium: " + error.message);
  await track(user, "payment_success", { plan: plan.id, provider: args.provider, amount: args.amount, currency: args.currency });
  await sb.rpc("check_rewards", { p_user: args.userId });

  // VIP: own trainer (came by a trainer's link) or a prompt to choose one; the owner is told as well
  if ((plan as Plan & { tier?: number }).tier === 3) {
    await onVipStart(args.userId).catch((e) => console.error("onVipStart", e));
    const u = (await sb.from("users").select("tg_id, first_name, username").eq("id", args.userId).maybeSingle()).data;
    const who = [u?.first_name, u?.username ? "@" + u.username : null].filter(Boolean).join(" ");
    for (const chat of await adminChatIds()) {
      await tg("sendMessage", { chat_id: chat, text: `🏅 Новый клиент VIP: ${who || u?.tg_id}\nТренер назначится автоматически (свой / выбор клиента / по очереди через 24 ч). Сменить можно в админке.` }).catch(() => {});
    }
  }

  // Referral reward: the inviter gets 7 free days on the friend's FIRST payment.
  if (user.referrer_id) {
    const { count } = await sb.from("payments").select("id", { count: "exact", head: true })
      .eq("user_id", args.userId).eq("status", "paid");
    if (count === 1) {
      await sb.rpc("grant_premium", {
        p_user: user.referrer_id,
        p_plan: null,
        p_provider: "promo",
        p_days: REFERRAL_REWARD_DAYS,
        p_ref: `referral:${args.userId}`,
        p_period_end: null,
      });
      await sb.rpc("award_xp", { p_user: user.referrer_id, p_kind: "referral", p_amount: 200, p_ref: null });
    }
  }
  return until as string;
}

/** One free trial per user. Partners may give a longer trial to their audience. */
export async function startTrial(user: UserRow): Promise<string> {
  const sb = db();
  const { count } = await sb.from("subscriptions").select("id", { count: "exact", head: true }).eq("user_id", user.id);
  if ((count ?? 0) > 0) throw new HttpError(409, "trial_already_used");
  let days = TRIAL_DAYS_DEFAULT;
  if (user.partner_id) {
    const p = await sb.from("partners").select("trial_days").eq("id", user.partner_id).maybeSingle();
    days = p.data?.trial_days ?? days;
  }
  const end = new Date(Date.now() + days * 86400_000).toISOString();
  must(
    await sb.from("subscriptions").insert({
      user_id: user.id,
      provider: "promo",
      status: "trial",
      current_period_end: end,
    }),
    "trial.insert",
  );
  await track(user, "trial_start", { days });
  return end;
}

/** Marks a Stars payment refunded and ends the linked subscription. */
export async function refundPayment(txId: string): Promise<string | null> {
  const sb = db();
  const pay = await sb.from("payments").update({ status: "refunded" })
    .eq("provider", "stars").eq("provider_tx_id", txId).select("user_id").maybeSingle();
  if (!pay.data) return null;
  await sb.from("subscriptions").update({ status: "canceled", current_period_end: new Date().toISOString() })
    .eq("provider_ref", txId);
  return pay.data.user_id as string;
}
