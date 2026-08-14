/**
 * Evidence-backed insight generation.
 *
 * Every insight states what was measured, over which window, on what sample,
 * how confident we are, and what to do next. When the sample is too small we
 * say "collecting more data" instead of inventing a finding — and we never
 * describe a correlation as a cause.
 */
import type { BreakdownRow as RevenueRow, Summary } from "./analytics.server";
import type { BreakdownRow, Totals } from "./stats.server";

export type Confidence = "low" | "medium" | "high";

export type RichInsight = {
  id: string;
  kind:
    | "revenue"
    | "acquisition"
    | "landing"
    | "channel"
    | "campaign"
    | "audience"
    | "traffic"
    | "goal"
    | "funnel"
    | "ltv"
    | "technology"
    | "engagement";
  severity: "opportunity" | "risk" | "info";
  title: string;
  finding: string;
  numbers: string[];
  recommendation: string;
  sampleSize: number;
  confidence: Confidence;
  impactMinor: number;
  siteLabel: string;
  periodLabel: string;
};

function confidenceFor(sample: number): Confidence {
  if (sample >= 500) return "high";
  if (sample >= 100) return "medium";
  return "low";
}

function money(minor: number, currency: string): string {
  return new Intl.NumberFormat("en-US", {
    style: "currency",
    currency,
    maximumFractionDigits: 0,
  }).format(minor / 100);
}

const pct = (v: number, digits = 1) => `${(v * 100).toFixed(digits)}%`;

export type InsightInput = {
  siteLabel: string;
  periodLabel: string;
  currency: string;
  summary: Summary;
  previous: Summary;
  sources: RevenueRow[];
  landings: RevenueRow[];
  campaigns: RevenueRow[];
  totals: Totals;
  comparison: Totals | null;
  pages: BreakdownRow[];
  entries: BreakdownRow[];
  exits: BreakdownRow[];
  channels: BreakdownRow[];
  devices: BreakdownRow[];
  browsers: BreakdownRow[];
  visitorTypes: BreakdownRow[];
  goals: { name: string; completions: number; conversionRate: number; visitors: number }[];
  funnels: {
    name: string;
    steps: { label: string; entered: number; dropOff: number; overallConversion: number }[];
  }[];
};

export function buildRichInsights(input: InsightInput): RichInsight[] {
  const out: RichInsight[] = [];
  const base = {
    siteLabel: input.siteLabel,
    periodLabel: input.periodLabel,
  };
  const rpv = input.summary.rpvMinor;
  const cur = input.currency;

  // ---------------------------------------------------------------- revenue
  const revenueDelta = input.summary.revenueMinor - input.previous.revenueMinor;
  if (input.previous.revenueMinor > 0 && Math.abs(revenueDelta) / input.previous.revenueMinor > 0.1) {
    out.push({
      ...base,
      id: "revenue-trend",
      kind: "revenue",
      severity: revenueDelta >= 0 ? "opportunity" : "risk",
      title: revenueDelta >= 0 ? "Revenue is up on the previous period" : "Revenue is down on the previous period",
      finding: `Attributed revenue moved from ${money(input.previous.revenueMinor, cur)} to ${money(input.summary.revenueMinor, cur)} across an equal-length window.`,
      numbers: [
        `${money(Math.abs(revenueDelta), cur)} change`,
        `${input.summary.visitors.toLocaleString()} visitors`,
        `${input.summary.purchases.toLocaleString()} orders`,
      ],
      recommendation:
        revenueDelta >= 0
          ? "Look at the channel breakdown below and put more effort behind whatever grew."
          : "Compare channels against the previous period before changing spend — traffic mix usually moves first.",
      sampleSize: input.summary.visitors,
      confidence: confidenceFor(input.summary.visitors),
      impactMinor: Math.abs(revenueDelta),
    });
  }

  // ------------------------------------------------------------ acquisition
  const meaningful = input.sources.filter((s) => s.visitors >= 30);
  const best = meaningful.filter((s) => s.rpvMinor > rpv).sort((a, b) => b.rpvMinor - a.rpvMinor)[0];
  if (best && rpv > 0) {
    out.push({
      ...base,
      id: `scale-${best.key}`,
      kind: "acquisition",
      severity: "opportunity",
      title: `${best.key} earns more per visitor than the site average`,
      finding: `Visitors arriving from ${best.key} are associated with ${money(best.rpvMinor, cur)} revenue per visitor versus ${money(rpv, cur)} site-wide. This is an association, not proof that the channel causes higher spend.`,
      numbers: [
        `${best.visitors.toLocaleString()} visitors`,
        `${pct(best.conversionRate, 2)} conversion`,
        `${money(best.revenueMinor, cur)} revenue`,
      ],
      recommendation: "Test a budget or effort increase on this channel and re-check RPV after the next period.",
      sampleSize: best.visitors,
      confidence: confidenceFor(best.visitors),
      impactMinor: Math.round((best.rpvMinor - rpv) * best.visitors),
    });
  }

  const worst = meaningful
    .filter((s) => s.visitors >= 100 && s.rpvMinor < rpv * 0.4)
    .sort((a, b) => b.visitors - a.visitors)[0];
  if (worst) {
    out.push({
      ...base,
      id: `leak-${worst.key}`,
      kind: "channel",
      severity: "risk",
      title: `${worst.key} sends volume but little revenue`,
      finding: `${worst.visitors.toLocaleString()} visitors from ${worst.key} produced ${money(worst.revenueMinor, cur)}, well below the ${money(rpv, cur)} per-visitor site average.`,
      numbers: [
        `${money(worst.rpvMinor, cur)} RPV`,
        `${pct(worst.conversionRate, 2)} conversion`,
        `${worst.sessions.toLocaleString()} sessions`,
      ],
      recommendation: "Review the landing experience for this source, or reduce spend until RPV improves.",
      sampleSize: worst.visitors,
      confidence: confidenceFor(worst.visitors),
      impactMinor: Math.round((rpv - worst.rpvMinor) * worst.visitors),
    });
  }

  // ------------------------------------------------------------- underused
  const underused = input.channels
    .filter((c) => c.sessions >= 20 && c.sessions < input.totals.sessions * 0.1)
    .sort((a, b) => a.bounceRate - b.bounceRate)[0];
  if (underused && underused.bounceRate < 0.4) {
    out.push({
      ...base,
      id: `underused-${underused.key}`,
      kind: "channel",
      severity: "opportunity",
      title: `${underused.key} is small but engaged`,
      finding: `${underused.key} accounts for only ${pct(underused.sessions / Math.max(input.totals.sessions, 1), 0)} of sessions, yet bounces least of all channels.`,
      numbers: [
        `${underused.sessions.toLocaleString()} sessions`,
        `${pct(underused.bounceRate, 0)} bounce`,
        `${underused.pageviews.toLocaleString()} pageviews`,
      ],
      recommendation: "Give this channel more volume and watch whether the engagement holds at scale.",
      sampleSize: underused.sessions,
      confidence: confidenceFor(underused.sessions),
      impactMinor: 0,
    });
  }

  // -------------------------------------------------------------- campaigns
  const campaign = input.campaigns.filter((c) => c.key !== "(none)" && c.visitors >= 30)[0];
  if (campaign) {
    out.push({
      ...base,
      id: `campaign-${campaign.key}`,
      kind: "campaign",
      severity: campaign.rpvMinor >= rpv ? "opportunity" : "risk",
      title: `Campaign "${campaign.key}" is your largest tracked campaign`,
      finding: `It brought ${campaign.visitors.toLocaleString()} visitors and ${money(campaign.revenueMinor, cur)} of attributed revenue in this window.`,
      numbers: [`${money(campaign.rpvMinor, cur)} RPV`, `${pct(campaign.conversionRate, 2)} conversion`],
      recommendation:
        campaign.rpvMinor >= rpv
          ? "Keep it running and clone the creative to a second audience."
          : "Tighten targeting or the landing page before spending more.",
      sampleSize: campaign.visitors,
      confidence: confidenceFor(campaign.visitors),
      impactMinor: Math.round(Math.abs(campaign.rpvMinor - rpv) * campaign.visitors),
    });
  }

  // ---------------------------------------------------------- new/returning
  const returning = input.visitorTypes.find((v) => v.key === "Returning");
  const fresh = input.visitorTypes.find((v) => v.key === "New");
  if (returning && fresh && returning.sessions + fresh.sessions >= 50) {
    const share = returning.sessions / Math.max(returning.sessions + fresh.sessions, 1);
    out.push({
      ...base,
      id: "new-vs-returning",
      kind: "audience",
      severity: "info",
      title: share > 0.35 ? "Returning visitors carry a large share of sessions" : "Most sessions come from new visitors",
      finding: `Returning visitors account for ${pct(share, 0)} of sessions, with ${Math.round(returning.avgDuration)}s average visit versus ${Math.round(fresh.avgDuration)}s for new visitors.`,
      numbers: [
        `${returning.sessions.toLocaleString()} returning sessions`,
        `${fresh.sessions.toLocaleString()} new sessions`,
      ],
      recommendation:
        share > 0.35
          ? "Lean into retention: repeat-purchase prompts and saved carts pay off here."
          : "Acquisition is doing the work — make the first visit convert harder.",
      sampleSize: returning.sessions + fresh.sessions,
      confidence: confidenceFor(returning.sessions + fresh.sessions),
      impactMinor: 0,
    });
  }

  // ------------------------------------------------------------ traffic swing
  if (input.comparison && input.comparison.visitors >= 50) {
    const change = (input.totals.visitors - input.comparison.visitors) / input.comparison.visitors;
    if (Math.abs(change) > 0.25) {
      out.push({
        ...base,
        id: "traffic-swing",
        kind: "traffic",
        severity: change > 0 ? "opportunity" : "risk",
        title: change > 0 ? "Traffic jumped versus the comparison period" : "Traffic dropped versus the comparison period",
        finding: `Visitors moved from ${input.comparison.visitors.toLocaleString()} to ${input.totals.visitors.toLocaleString()} (${pct(change, 0)}).`,
        numbers: [
          `${input.totals.sessions.toLocaleString()} sessions`,
          `${input.totals.pageviews.toLocaleString()} pageviews`,
        ],
        recommendation: "Check the channel and referrer breakdowns to see which source moved before drawing conclusions.",
        sampleSize: input.totals.visitors,
        confidence: confidenceFor(input.totals.visitors),
        impactMinor: 0,
      });
    }
  }

  // ------------------------------------------------------------------ goals
  for (const goal of input.goals.slice(0, 3)) {
    if (goal.visitors < 10) continue;
    out.push({
      ...base,
      id: `goal-${goal.name}`,
      kind: "goal",
      severity: goal.conversionRate < 0.02 ? "risk" : "info",
      title: `Goal "${goal.name}" converts at ${pct(goal.conversionRate, 2)}`,
      finding: `${goal.completions.toLocaleString()} completions from ${goal.visitors.toLocaleString()} converting visitors in this window.`,
      numbers: [`${goal.completions.toLocaleString()} completions`],
      recommendation:
        goal.conversionRate < 0.02
          ? "Move the goal action higher on the page and remove competing calls to action."
          : "Healthy — track it against the funnel below.",
      sampleSize: goal.visitors,
      confidence: confidenceFor(goal.visitors),
      impactMinor: 0,
    });
  }

  // ---------------------------------------------------------------- funnels
  for (const funnel of input.funnels.slice(0, 3)) {
    const leak = funnel.steps
      .slice(1)
      .sort((a, b) => b.dropOff - a.dropOff)[0];
    const entered = funnel.steps[0]?.entered ?? 0;
    if (!leak || entered < 20) continue;
    out.push({
      ...base,
      id: `funnel-${funnel.name}-${leak.label}`,
      kind: "funnel",
      severity: "risk",
      title: `"${funnel.name}" leaks most at ${leak.label}`,
      finding: `${pct(leak.dropOff, 0)} of visitors who reached the previous step never arrived at ${leak.label}.`,
      numbers: [
        `${entered.toLocaleString()} entered the funnel`,
        `${pct(funnel.steps[funnel.steps.length - 1]?.overallConversion ?? 0, 1)} finish`,
      ],
      recommendation: "Fix the step before this one first — it is the cheapest conversion you can buy.",
      sampleSize: entered,
      confidence: confidenceFor(entered),
      impactMinor: Math.round(leak.dropOff * entered * rpv),
    });
  }

  // -------------------------------------------------------------------- LTV
  if (input.summary.payingCustomers >= 10) {
    out.push({
      ...base,
      id: "ltv",
      kind: "ltv",
      severity: "info",
      title: `Average customer is worth ${money(input.summary.ltvMinor, cur)}`,
      finding: `${input.summary.payingCustomers.toLocaleString()} paying customers generated ${money(input.summary.revenueMinor, cur)} at ${money(input.summary.aovMinor, cur)} average order value.`,
      numbers: [`${pct(input.summary.conversionRate, 2)} conversion`],
      recommendation: "Use this as your acquisition ceiling when setting cost-per-customer targets.",
      sampleSize: input.summary.payingCustomers,
      confidence: confidenceFor(input.summary.payingCustomers),
      impactMinor: 0,
    });
  }

  // ------------------------------------------------------------- technology
  const weakBrowser = input.browsers
    .filter((b) => b.sessions >= 40 && b.key !== "(unknown)")
    .sort((a, b) => b.bounceRate - a.bounceRate)[0];
  const siteBounce =
    input.totals.sessions > 0 ? input.totals.bouncedSessions / input.totals.sessions : 0;
  if (weakBrowser && weakBrowser.bounceRate > siteBounce + 0.15) {
    out.push({
      ...base,
      id: `tech-${weakBrowser.key}`,
      kind: "technology",
      severity: "risk",
      title: `${weakBrowser.key} visitors bounce more than average`,
      finding: `${pct(weakBrowser.bounceRate, 0)} of ${weakBrowser.key} sessions end on the first page versus ${pct(siteBounce, 0)} site-wide. This may point to a rendering or performance issue, but it is not proof of one.`,
      numbers: [`${weakBrowser.sessions.toLocaleString()} sessions`],
      recommendation: "Load your top entry page in this browser and check layout and console errors.",
      sampleSize: weakBrowser.sessions,
      confidence: confidenceFor(weakBrowser.sessions),
      impactMinor: 0,
    });
  }

  // ------------------------------------------------------------- exit pages
  const exit = input.exits.filter((e) => e.sessions >= 30)[0];
  if (exit) {
    out.push({
      ...base,
      id: `exit-${exit.key}`,
      kind: "engagement",
      severity: "opportunity",
      title: `${exit.key} is your most common exit page`,
      finding: `${exit.sessions.toLocaleString()} sessions ended on ${exit.key} in this window.`,
      numbers: [`${pct(exit.bounceRate, 0)} bounce`, `${Math.round(exit.avgDuration)}s average visit`],
      recommendation: "Add an obvious next step on this page — a related product, or the checkout link.",
      sampleSize: exit.sessions,
      confidence: confidenceFor(exit.sessions),
      impactMinor: 0,
    });
  }

  const landing = input.landings
    .filter((l) => l.visitors >= 50 && l.rpvMinor < rpv * 0.5)
    .sort((a, b) => b.visitors - a.visitors)[0];
  if (landing) {
    out.push({
      ...base,
      id: `landing-${landing.key}`,
      kind: "landing",
      severity: "opportunity",
      title: `${landing.key} underperforms as an entry page`,
      finding: `${landing.visitors.toLocaleString()} visitors land here but generate ${money(landing.rpvMinor, cur)} per visitor against a ${money(rpv, cur)} site average.`,
      numbers: [`${money(landing.revenueMinor, cur)} revenue`, `${pct(landing.conversionRate, 2)} conversion`],
      recommendation: "Match the page's promise to the ad or link that sends the traffic.",
      sampleSize: landing.visitors,
      confidence: confidenceFor(landing.visitors),
      impactMinor: Math.round((rpv - landing.rpvMinor) * landing.visitors),
    });
  }

  if (out.length === 0) {
    out.push({
      ...base,
      id: "collecting",
      kind: "traffic",
      severity: "info",
      title: "Collecting more data",
      finding: `There isn't enough traffic in this window to say anything reliable yet — ${input.totals.visitors.toLocaleString()} visitors and ${input.totals.sessions.toLocaleString()} sessions so far.`,
      numbers: [],
      recommendation: "Widen the date range, or keep the tracker running and check back tomorrow.",
      sampleSize: input.totals.visitors,
      confidence: "low",
      impactMinor: 0,
    });
  }

  return out.sort((a, b) => b.impactMinor - a.impactMinor);
}
