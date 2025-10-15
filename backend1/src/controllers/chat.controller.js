// src/controllers/chat.controller.js
import sessions from "../services/sessionStore.js";
import validate from "../tools/validation.js";
import verifyMobile from "../tools/database.js";
import { checkEligibility } from "../tools/eligibility.js";
import { calcPAA } from "../tools/paa.js";
import { negotiate, evaluateCounter} from "../tools/negotiation.js";
import { calcEMI } from "../tools/emi.js";
import { compareField, feedbackFor } from "../tools/compare.js";
import { respondWithPolicy } from "../services/llm.js";

const FIELD_QUESTIONS = {
  full_name: "Great! To get started, what is your full name?",
  dob: "Thank you. What is your date of birth in YYYY-MM-DD format?",
  employment_status: "Perfect. Are you Salaried or Self-Employed?",
  monthly_salary: "Understood. What is your net monthly salary?",
  annual_turnover: "Understood. What is your annual business turnover?",
  existing_emis:
    "And finally, do you have any existing monthly EMIs? If so, what is the total amount? (Enter '0' or 'no' if none).",
};

const VAL_MAP = {
  mobile: "mobile",
  full_name: "name",
  dob: "dob",
  employment_status: "employment_status",
  monthly_salary: "monthly_salary",
  annual_turnover: "annual_turnover",
  existing_emis: "existing_emis",
};

const getNextField = (p) => {
  if (p.mobile == null) return "mobile";
  if (p.full_name == null) return "full_name";
  if (p.dob == null) return "dob";
  if (p.employment_status == null) return "employment_status";
  if (p.employment_status) {
    if ((p.employment_status || "").toLowerCase() === "salaried" && p.monthly_salary == null)
      return "monthly_salary";
    if ((p.employment_status || "").toLowerCase() !== "salaried" && p.annual_turnover == null)
      return "annual_turnover";
  }
  if (p.existing_emis == null) return "existing_emis";
  return "collection_complete";
};

const addToHistory = (s, role, text) => {
    if (!s.history) s.history = [];
    s.history.push({ role, text });
    if (s.history.length > 10) {
        s.history.shift();
    }
};

const reply = (res, s, text, showAcceptOfferBtn = false) => {
  addToHistory(s, 'bot', text);
  res.json({
    response: text,
    stage: s.current_stage,
    profile: s.profile,
    showAcceptOfferBtn,
    final_selection: s.final_selection,
  });
};

const parseTenureMonths = (text) => {
  const t = (text || "").toLowerCase();
  const m1 = t.match(/(\d+(?:\.\d+)?)\s*(year|yr|years)/);
  if (m1) return Math.round(parseFloat(m1[1]) * 12);
  const m2 = t.match(/(\d+(?:\.\d+)?)\s*(month|mo|months)/);
  if (m2) return Math.round(parseFloat(m2[1]));
  const m3 = t.match(/^\s*(\d{1,3})\s*$/);
  if (m3) return Math.round(parseFloat(m3[1]));
  return null;
};

const parseAmount = (text) => {
  if (!text) return null;
  const t = text.toLowerCase().replace(/,/g, "");
  let mult = 1;
  if (t.includes("cr") || t.includes("crore")) mult = 1e7;
  else if (t.includes("lakh") || /(^|\d)l($|[^a-z])/.test(t)) mult = 1e5;
  else if (t.includes("k")) mult = 1e3;
  const m = t.match(/\d+\.?\d*/);
  return m ? parseFloat(m[0]) * mult : null;
};

const parseRate = (text) => {
  if (!text) return null;
  const t = text.toLowerCase();
  const m = t.match(/(\d+\.?\d*)\s*%/);
  if (m) return parseFloat(m[1]);
  const m2 = t.match(/(?:at|rate)\s*(\d+\.?\d*)/);
  if (m2) return parseFloat(m2[1]);
  return null;
};

export async function chatHandler(req, res) {
  const { session_id = "default", message = "" } = req.body || {};
  if (!sessions.has(session_id)) {
    sessions.create(session_id, {
      current_stage: "language",
      profile: { consent_given: false, language: "English", existing_emis: 0 },
      db_record: null,
      history: [],
      final_selection: null,
    });
  }
  const s = sessions.get(session_id);
  const p = s.profile;
  const text = String(message || "").trim();
  addToHistory(s, "user", text);


  // LANGUAGE
  if (s.current_stage === "language") {
    const low = text.toLowerCase();
    if (/(english|hindi|gujarati)/.test(low)) {
      p.language = /hindi/.test(low)
        ? "Hindi"
        : /gujarati/.test(low)
        ? "Gujarati"
        : "English";
      s.current_stage = "consent";
      return reply(
        res,
        s,
        `Great! I'll communicate in ${p.language}.\n\nWelcome to Tata Capital. To proceed, I need your consent to contact you, check your credit score, and process documents. Do you agree?`
      );
    }
    return reply(
      res,
      s,
      "Which language do you want to communicate in? Options: English / Hindi / Gujarati"
    );
  }

  // CONSENT
  if (s.current_stage === "consent") {
    const low = text.toLowerCase();
    if (/(^|\b)(yes|agree|ok|sure|consent|y)\b/.test(low)) {
      p.consent_given = true;
      s.current_stage = "data_collection";
      return reply(
        res,
        s,
        "Thank you for your consent! Please enter your 10-digit mobile number to begin."
      );
    }
    if (/(^|\b)(no|don\'t|disagree|n)\b/.test(low)) {
      s.current_stage = "complete";
      return reply(
        res,
        s,
        "I understand. Thank you for your time. Have a great day!"
      );
    }
    return reply(res, s, "Please reply with 'Yes' or 'No' to continue.");
  }

  // DATA COLLECTION
  if (s.current_stage === "data_collection") {
    const field = getNextField(p);
    const resVal = validate(VAL_MAP[field], text);
    if (!resVal.valid) return reply(res, s, resVal.message);

    p[field] = resVal.value;
    if (resVal.age != null) p.age = resVal.age;

    if (field === "mobile") {
      s.db_record = verifyMobile(p.mobile);
      const preface = s.db_record
        ? "Thanks! We'll cross-check your answers with what we have on file as we go."
        : "Thanks! Let's create your profile.";
      return reply(res, s, `${preface}\n\n${FIELD_QUESTIONS["full_name"]}`);
    }

    let compareNote = null;
    if (s.db_record) {
      const cmp = compareField(field, p[field], s.db_record);
      compareNote = feedbackFor(field, cmp.status);
    }

    const nextField = getNextField(p);
    if (nextField === "collection_complete") {
      if (!p.credit_score) p.credit_score = 750;
      s.current_stage = "eligibility";
      const lead = compareNote ? `${compareNote}\n\n` : "";
      return reply(res, s, `${lead}Please check my eligibility.`);
    } else {
      const lead = compareNote ? `${compareNote}\n\n` : "";
      return reply(res, s, `${lead}${FIELD_QUESTIONS[nextField]}`);
    }
  }

  // ELIGIBILITY — choose tenure, compute PAA, then move to negotiation
  if (s.current_stage === "eligibility") {
    const chosenMonths = parseTenureMonths(text);

    if (chosenMonths) {
      const { paa, emi_capacity, foir, tenure_months } = calcPAA(
        p,
        chosenMonths
      );
      p.paa = paa;
      p.tenure_months = tenure_months;

      const msg = await respondWithPolicy({
        role: "Eligibility explainer",
        userText: text,
        history: s.history,
        facts: {
          profile: {
            credit_score: p.credit_score,
            employment_status: p.employment_status,
            language: p.language,
          },
          tenure_months,
          paa,
          emi_capacity,
          foir,
        },
        policy: {
          allowed_actions: ["inform_paa", "invite_amount", "suggest_next"],
          language: p.language || "English",
        },
        fallbackText: `For ${tenure_months} months, your PAA is ₹${paa.toLocaleString(
          "en-IN"
        )}. (FOIR ${(foir * 100).toFixed(
          0
        )}%, EMI cap ₹${emi_capacity.toLocaleString(
          "en-IN"
        )}). What amount would you like?`,
      });

      s.current_stage = "negotiation";
      return reply(res, s, msg);
    }

    return reply(
      res,
      s,
      `Select a tenure to see your PAA.\nQuick options: **12, 24, 36, 48, 60 months**.\nOr type your own (e.g., "18 months").`
    );
  }

  // NEGOTIATION
  if (s.current_stage === "negotiation") {
    const lastBotMsg = s.history.filter((h) => h.role === "bot").pop()?.text || "";
    const isConfirming = /\b(confirm|accept|yes|yep|okay|ok|go with|choose|lock it|proceed|ACCEPT_OFFER|correct)\b/i.test(text);
    const wasAskingForConfirmation = /\b(confirm|proceed|correct|like to proceed|works for you|happy with one of these)\b/i.test(lastBotMsg);
    const offersInLastMsg = (lastBotMsg.match(/₹([\d,]+)/g) || []).length;
    let isAmbiguousConfirmation = false;

    if (isConfirming && wasAskingForConfirmation) {
      if (offersInLastMsg > 1) {
        isAmbiguousConfirmation = true;
      } else {
        s.current_stage = "sanction";
        const amountMatch = lastBotMsg.match(/₹([\d,]+)/);
        const rateMatch = lastBotMsg.match(/at ([\d.]+)%/);
        const tenureMatch = lastBotMsg.match(/for (\d+) months/);
        if (amountMatch && rateMatch && tenureMatch) {
            s.final_selection = {
                amount: parseFloat(amountMatch[1].replace(/,/g, "")),
                rate: parseFloat(rateMatch[1]),
                tenure: parseInt(tenureMatch[1], 10),
                emi: calcEMI(parseFloat(amountMatch[1].replace(/,/g, "")), parseFloat(rateMatch[1]), parseInt(tenureMatch[1], 10)),
            };
        }
        return reply(res, s, "✅ Excellent! Preparing your sanction letter...");
      }
    }

    const tenure = p.tenure_months || 60;
    const requestedAmount = parseAmount(text);
    const requestedRate = parseRate(text);
    if (requestedAmount) p.loan_amount_requested = requestedAmount;
    const { emi_capacity } = calcPAA(p, tenure);

    if (requestedAmount && requestedRate) {
      const verdict = evaluateCounter({
        amount: requestedAmount,
        rate: requestedRate,
        paa: Number(p.paa || 0),
        credit_score: Number(p.credit_score || 750),
        emi_capacity: Number(emi_capacity || 0),
        tenure,
      });

      const msg = await respondWithPolicy({
        role: "Negotiation assistant",
        userText: text,
        history: s.history,
        facts: {
          asked_amount: requestedAmount,
          asked_rate: requestedRate,
          paa: p.paa || 0,
          emi_capacity,
          tenure,
          counter_verdict: verdict,
        },
        policy: {
          allowed_actions: [
            "accept_if_feasible",
            "offer_nearest_feasible",
            "explain_min_rate_or_reduce_amount",
            "suggest_increase_tenure_or_lower_amount",
            "invite_confirmation_or_new_counter",
          ],
          constraints: {
            max_amount: (p.paa || 0) * 2,
            min_rate: verdict.minRate,
            offers_from_tool_only: true,
            respect_emi_capacity: true,
          },
          language: p.language || "English",
        },
        fallbackText: verdict.feasible
          ? `We can proceed with ₹${Math.round(requestedAmount).toLocaleString(
              "en-IN"
            )} at ${requestedRate}% (tenure ${tenure} months). Would you like to confirm?`
          : verdict.suggestion
          ? `At ${requestedRate}%, the feasible amount is about ₹${Math.round(
              verdict.suggestion.amount
            ).toLocaleString("en-IN")} (min rate ${verdict.minRate}%).`
          : `That combination isn’t feasible. Try a lower amount, a longer tenure, or a rate at least ${verdict.minRate}%.`,
      });
      const showButton = verdict.feasible || verdict.suggestion;
      return reply(res, s, msg, showButton);
    }

    // Build negotiation context
    const data = negotiate({
      paa: Number(p.paa || 0),
      requested_amount: Number(p.loan_amount_requested || 0),
      credit_score: Number(p.credit_score || 750),
      emi_capacity: Number(emi_capacity || 0),
      tenure,
    });

    const wantsAlternatives = (t) =>
      /\b(alternative|alternatives|other option|other options|adjust|change|modify|more options)\b/i.test(
        t
      );
    const wantsLongerTenure = (t) =>
      /\b(longer tenure|increase tenure|\+?tenure|more months|extend tenure)\b/i.test(
        t
      ) || /\b(lower emi)\b/i.test(t);
    const wantsLowerEMI = (t) =>
      /\blower emi|reduce emi|smaller emi|less emi\b/i.test(t);
    const userAsksAlternatives =
      wantsAlternatives(text) || wantsLongerTenure(text) || wantsLowerEMI(text);
    const onlyOneOffer = Array.isArray(data.offers) && data.offers.length === 1;

    if (data.case === "rate_negotiation") {
      // amount ≤ PAA → negotiate rate within window (no A/B/C)
      const msg = await respondWithPolicy({
        role: "Negotiation assistant",
        userText: text,
        history: s.history,
        facts: {
          requested_amount: data.requested_amount,
          paa: data.paa,
          tenure: data.tenure,
          emi_capacity,
          min_rate: data.minRate,
          rate_window: data.rate_window,
          emi_at: data.emi_at,
          note: data.note,
        },
        policy: {
          allowed_actions: [
            "negotiate_within_rate_window",
            "highlight_tradeoffs_rate_vs_speed",
            "confirm_at_min_rate_if_user_accepts",
            "invite_counter_rate_or_amount",
          ],
          constraints: {
            min_rate: data.minRate,
            offers_from_tool_only: true,
            respect_emi_capacity: true,
          },
          language: p.language || "English",
        },
        fallbackText:
          `For ₹${Math.round(data.requested_amount).toLocaleString(
            "en-IN"
          )} (tenure ${tenure} mo): ` +
          `lowest possible rate is ${
            data.minRate
          }%. EMI about ₹${data.emi_at.min.toLocaleString("en-IN")}. ` +
          `Shall we proceed at this rate, or would you like to counter within the available window?`,
      });

      const showButton =
        /\b(proceed|confirm|accept|yes|yep|okay|ok|go with|choose|lock it)\b/i.test(
          text
        );
      return reply(res, s, msg, showButton);
    }

    if (userAsksAlternatives || onlyOneOffer) {
      // tenure-based alternatives toward the user's goal (if any)
      const goal =
        p.loan_amount_requested || data.offers?.[0]?.amount || p.paa || 0;
      const { buildAlternatives } = await import("../tools/negotiation.js");
      const alt = buildAlternatives({
        requested_amount: Number(p.loan_amount_requested || 0),
        user_goal_amount: goal,
        paa: Number(p.paa || 0),
        credit_score: Number(p.credit_score || 750),
        emi_capacity: Number(emi_capacity || 0),
        tenure,
      });

      const msg = await respondWithPolicy({
        role: "Negotiation assistant",
        userText: text,
        history: s.history,
        facts: {
          goal_amount: goal,
          current_tenure: tenure,
          emi_capacity,
          min_rate: alt.minRate,
          alternatives: alt.alternatives, // [{label, amount, rate, tenure, emi, rationale}]
        },
        policy: {
          allowed_actions: [
            "present_alternatives",
            "negotiate_toward_goal",
            "explain_tradeoffs",
            "invite_choice_or_custom_tenure",
          ],
          constraints: {
            min_rate: alt.minRate,
            offers_from_tool_only: true,
            respect_emi_capacity: true,
          },
          language: p.language || "English",
        },
        fallbackText: alt.alternatives.length
          ? `Here are feasible alternatives considering your EMI: ${alt.alternatives
              .map(
                (a) =>
                  `${a.label}: ₹${a.amount.toLocaleString("en-IN")} at ${
                    a.rate
                  }% for ${a.tenure} mo (EMI ₹${a.emi.toLocaleString("en-IN")})`
              )
              .join(" • ")}`
          : "Given your EMI capacity, try a lower amount or a longer tenure.",
      });

      return reply(res, s, msg);
    }

    // Amount > PAA → A/B/C (filtered) narrated by LLM
    if (!data.offers.length) {
      const msg = await respondWithPolicy({
        role: "Negotiation assistant",
        userText: text,
        history: s.history,
        facts: {
          requested_amount: p.loan_amount_requested || 0,
          paa: p.paa || 0,
          emi_capacity,
          tenure,
          offers: [],
          note: "No feasible offer at current inputs.",
        },
        policy: {
          allowed_actions: [
            "ask_lower_amount",
            "suggest_adjust_tenure",
            "explain_cap",
          ],
          constraints: {
            max_amount: (p.paa || 0) * 2,
            respect_emi_capacity: true,
          },
          language: p.language || "English",
        },
        fallbackText:
          "I couldn't find a feasible offer with the current details. Try a lower amount or a longer tenure.",
      });
      return reply(res, s, msg);
    }

    const msg = await respondWithPolicy({
      role: "Negotiation assistant",
      userText: text,
      history: s.history,
      facts: {
        requested_amount: p.loan_amount_requested || 0,
        paa: p.paa || 0,
        emi_capacity,
        tenure,
        offers: data.offers,
        min_rate: data.minRate,
        note: data.note || null,
      },
      policy: {
        allowed_actions: [
          "present_offers",
          "compare_offers_briefly",
          "invite_choice_or_counter",
          "acknowledge_note",
        ],
        constraints: {
          max_amount: (p.paa || 0) * 2,
          offers_from_tool_only: true,
          respect_emi_capacity: true,
        },
        selection_rules: {
          best_rate_is_lowest: true,
          best_emi_is_lowest: true,
        },
        language: p.language || "English",
      },
      fallbackText:
        "Here are your loan options. Choose A/B/C or share a desired amount and rate.",
    });

    const showButton =
      /\b(confirm|accept|yes|yep|okay|ok|go with|choose|lock it|proceed|option\s*[abc])\b/i.test(
        text
      );
    return reply(res, s, msg, showButton);
  }

  // SANCTION
  if (s.current_stage === "sanction") {
    // The frontend will now handle the display of the sanction letter.
    // The backend's job is to confirm the final step.
    return reply(
      res,
      s,
      "🎉 LOAN APPROVED! Your sanction letter is ready. Thank you for choosing Tata Capital! 🙏"
    );
  }

  return reply(
    res,
    s,
    "Your application is complete. Start a new session to begin again."
  );
}

export async function resetHandler(req, res) {
  const { session_id = "default" } = req.body || {};
  sessions.remove(session_id);
  res.json({ message: "Session reset successfully" });
}
