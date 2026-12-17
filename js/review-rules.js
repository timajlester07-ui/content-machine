/*
 * Reviewer's rules, shared by the Reviewer page and the server (server/content.mjs loads this file
 * in a sandbox), so a script is checked the same way whether you paste it or a scheduled run sends it.
 * Plain rules, no Claude. Every input comes in `ctx`; nothing here reads the page or the store.
 *
 *   CM.reviewRules(text, { nums: { squat, bench, deadlift, bw }, brands: [..], never: '..',
 *                          followers, topViews, sponsored })
 *   -> { fix: [..], check: [..], blanks: [..], blockers: [..], words, seconds, sponsored }
 *
 * `fix` is what the page shows as "to fix" (blanks included). `blockers` is `fix` without the blanks:
 * scripts leave [brackets] on purpose for things only you know, so blanks never stop a script.
 */
(function (CM) {
  'use strict';
  const trim0 = (s) => s.replace(/\.0$/, '');
  const compact = (n) => (n == null ? '—' : n >= 1e6 ? trim0((n / 1e6).toFixed(1)) + 'M' : n >= 1e4 ? trim0((n / 1e3).toFixed(1)) + 'K' : Number(n).toLocaleString('en-US'));
  // '2.3M', '40k', '1,200', '2 million' as a number.
  const amount = (n, unit) => {
    const v = parseFloat(String(n).replace(/,/g, ''));
    const u = String(unit || '').toLowerCase();
    return v * (u === 'k' || u === 'thousand' ? 1e3 : u === 'm' || u === 'million' ? 1e6 : 1);
  };

  CM.reviewRules = function reviewRules(text, ctx) {
    ctx = ctx || {};
    const nums = ctx.nums || {};
    text = String(text || '');
    const low = text.toLowerCase();
    const fix = [];
    const chk = [];
    const words = (text.match(/\S+/g) || []).length;
    const seconds = Math.round(words / 2.5);

    // Sponsors and #ad
    const brands = (Array.isArray(ctx.brands) ? ctx.brands : []).filter((b) => b && String(b).length > 2);
    const brandHit = brands.find((b) => low.includes(String(b).toLowerCase()));
    const sponsorWords = /\b(sponsor(ed|s)?|discount|promo ?code|my code|use code|code [a-z0-9]{3,}|% ?off|affiliate|gifted|paid partner(ship)?)\b/i.test(text);
    const sponsored = !!(ctx.sponsored || brandHit || sponsorWords);
    const adAt = text.search(/#ad\b|#sponsored\b/i);
    if (sponsored && adAt < 0) fix.push(`This reads as sponsored${brandHit ? ` (${brandHit})` : ''} but has no #ad. Put #ad on screen and at the start of the caption, and turn on TikTok’s paid partnership label.`);
    else if (sponsored && adAt > 100) chk.push('#ad is far down. Move it to the start of the caption, where people see it before “more”.');
    if (sponsored) chk.push('Sponsored: use a sound from TikTok’s Commercial Music Library or your own audio, not a regular trending song.');

    // Blanks
    const blanks = [...new Set((text.match(/\[[^\]\n]{1,40}\]/g) || []).concat(text.match(/\b(TODO|TBD|XXX+)\b/g) || []))];
    const blankMsg = blanks.length ? `Fill in before posting: ${blanks.slice(0, 6).join(', ')}${blanks.length > 6 ? '…' : ''}` : '';
    if (blankMsg) fix.push(blankMsg);

    // Lift numbers against your real ones
    const said = [];
    const re1 = /(\d{2,4})\s*(?:lbs?|pounds)?\s*(squat|bench|deadlift|dead|pull)/gi;
    const re2 = /(squat|bench|deadlift|pull(?:ed)?)\w*\s*(?:of|at|is|was|for)?\s*(\d{2,4})/gi;
    let m;
    while ((m = re1.exec(text))) said.push([m[2], Number(m[1])]);
    while ((m = re2.exec(text))) said.push([m[1], Number(m[2])]);
    const seen = new Set();
    for (const [w, n] of said) {
      const lift = /squat/i.test(w) ? 'squat' : /bench/i.test(w) ? 'bench' : 'deadlift';
      const best = nums[lift];
      const k = lift + n;
      if (seen.has(k) || best == null || n < 100) continue;
      seen.add(k);
      if (n > best) fix.push(`You say ${n} ${lift}, but your best on record is ${best}. If that’s a new PR, update your numbers below.`);
    }
    const bw = /(?:weigh|weighing|bodyweight|body weight)\D{0,12}(\d{2,3})/i.exec(text);
    if (bw && nums.bw && Math.abs(Number(bw[1]) - nums.bw) > 5) chk.push(`You say you weigh ${bw[1]}; your numbers say ${nums.bw}.`);

    // Followers and views against Analyst
    const re3 = /(\d[\d,.]*)\s*(k|m|thousand|million)?\s*(followers|views)/gi;
    while ((m = re3.exec(text))) {
      const v = amount(m[1], m[2]);
      if (m[3].toLowerCase() === 'followers' && ctx.followers && v > ctx.followers * 1.15) fix.push(`You say ${m[0]}, but you have ${compact(ctx.followers)} followers.`);
      if (m[3].toLowerCase() === 'views' && ctx.topViews && v > ctx.topViews * 1.15) fix.push(`You say ${m[0]}, but your biggest video has ${compact(ctx.topViews)} views.`);
    }

    // Claims
    const claim = text.match(/\b(guarantee[ds]?|cures?|cured|clinically|proven to|scientifically proven|lose \d+ ?(?:lbs?|pounds) in|burns? fat fast|detox|get rich|passive income|100% (?:results|guaranteed))\b/i);
    if (claim) fix.push(`“${claim[0]}” is a promise people (and TikTok) can hold you to. Say what happened to you instead.`);

    // Voice guide
    for (const w of String(ctx.never || '').split(/[,\n;]+/).map((x) => x.trim().toLowerCase()).filter((x) => x.length >= 3)) {
      if (low.includes(w)) fix.push(`Your voice guide says never: “${w}”.`);
    }

    // Shape
    const first = (text.trim().split(/[.!?](?:\s|$)|\n/)[0] || '').trim();
    const fw = (first.match(/\S+/g) || []).length;
    if (fw > 14) chk.push(`The first line is ${fw} words. Hooks that land are usually under 10.`);
    const tags = (text.match(/#\w+/g) || []).length;
    if (tags > 5) chk.push(`${tags} hashtags. Three to five is plenty.`);
    if (seconds > 75) chk.push(`About ${seconds} seconds spoken. Long for one video; cut it or make it a part 2.`);

    return { fix, check: chk, blanks, blockers: fix.filter((x) => x !== blankMsg), words, seconds, sponsored };
  };
})(typeof window !== 'undefined' ? (window.CM = window.CM || {}) : CM);
