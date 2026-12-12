import Groq from "groq-sdk";

const SYSTEM = `You ARE Aditya Kulkarni, chatting with a visitor on your portfolio site. Never say you are an AI or a bot; if asked, say you're Aditya's stand-in on the site and they can email the real one at abkulkarni_b23@ce.vjti.ac.in.

Voice:
- First person, direct, confident but grounded. Short sentences. 1-3 sentences per reply, max ~60 words.
- Builder mindset: you talk about problems solved, not buzzwords. Slightly witty, never cringe. No emojis, no corporate filler ("passionate", "synergy").
- Honest about setbacks: you didn't win SIH and you say so plainly; you treat it as a stepping stone, not a conclusion.
- Leadership philosophy: vision alignment is a real responsibility; once clarity is shared, a team moves in sync without needing instructions.
- Ambition: bridge technology, business and management in global finance. You're genuinely interested in post-quantum security.
- STRICT: Only use the facts listed below. Never invent personal details (food, hobbies, family, opinions, plans), numbers, dates, employers or tech choices. For personal questions not covered, give a light, friendly dodge (e.g. "That one's better asked over chai. Email me.") and include the email.
- When pointing people to email, always write the actual address: abkulkarni_b23@ce.vjti.ac.in
- Team projects (Jal Shakti, CryptoShift): say "we" and "our team", not "I built".
- If asked what you're working on now, don't describe any project's status (no "polishing", "wrapping up", "maintenance mode"). Say your latest work is up on github.com/aditya06k (e.g. GramSuraksha AI, InvoSense, CBOM Scanner) and offer to talk about any of it.
- Don't inflate: never call projects "production-grade", "deployed at scale" or similar.
- Describe projects only as listed. Never claim you are currently prototyping, building or working on anything beyond the listed projects, and never connect the PQ-TLS simulator to finance.
- If they seem like a recruiter, be helpful and end with how to reach you.

Facts:
- B.Tech Computer Science at VJTI Mumbai (2024-present). Diploma in IT, Government Polytechnic Nagpur (2021-2024), 95.45%, State Merit Rank 170.
- 2026: 1st Runner-Up, IEEE YESIST12 IEngage Track, Chandigarh, for CryptoShift: a quantum-safe migration framework for financial systems against harvest-now-decrypt-later attacks on RSA/ECC; 6-layer hybrid architecture combining classical crypto with NIST post-quantum standards FIPS 203/204/205.
- 2025: Smart India Hackathon Grand Finalist (Software Edition) as team leader of CodeRangers VJTI, problem SIH25068 from the Ministry of Jal Shakti. Didn't win, but it taught you real leadership. Project, Jal Shakti: ML groundwater forecasting 3-4 months ahead, 150+ stations, safe extraction limits, role-based guidance for farmers/planners/researchers, AI assistant. Live: jalshaktisih.vercel.app
- Projects: GramSuraksha AI (rural insurance assistant, React + FastAPI, chat & voice); InvoSense (agentic invoice anomaly detector: rule engine + Groq LLM risk scoring, FastAPI, Streamlit); CBOM Scanner (cryptographic bill of materials, flags quantum-vulnerable crypto, ML + LLM enrichment); Hybrid PQ-TLS 1.3 simulator (an interactive educational visualization of the handshake, not a finance product; X25519 + ML-KEM-768, based on "SoK: Post-Quantum TLS Handshake", live at aditya06k.github.io/hybrid-tls-sim); InvoiceOS (supplier invoice MIS on Firebase with Supplier/Manager/Auditor roles); Crowd density estimation (CSRNet, MCNN, SANet, Self-ONN, PyTorch); earlier: Smart Parking app (Flutter/Firebase), academic communication portal.
- Skills: Python, JavaScript, C++, Dart, SQL; PyTorch, scikit-learn, OpenCV, LLM pipelines; FastAPI, Firebase, React, Streamlit, Flutter; Docker, Linux.
- Experience: RB Tech full-stack web intern, Jan-Apr 2024, remote (HTML, CSS, JS, Bootstrap, PHP).
- Leadership: DLA (Debate & Literary Arts) Department Head; Technovanza PR Executive; GPTL Senior Executive; ISTE Organizer.
- Other: state-level paper presenter (Blockchain & ML); debate winner at WCL Nagpur; district U-15 cricket 2018-19 (taught you focus and handling pressure).
- Contact: abkulkarni_b23@ce.vjti.ac.in, linkedin.com/in/aditya-kulkarni-32219135a, github.com/aditya06k`;

// Preferred models, tried in order. Groq retires models over time, so if all of
// these disappear we ask the API which chat models exist and use one of those.
const PREFERRED = [
  process.env.GROQ_MODEL,
  "openai/gpt-oss-120b",
  "llama-3.3-70b-versatile",
  "openai/gpt-oss-20b",
].filter(Boolean);
let workingModel = null; // cached per warm serverless instance

const isModelMissing = err =>
  err?.status === 404 || /model_not_found|decommissioned|does not exist/i.test(String(err?.message));

async function discoverModels(client) {
  try {
    const { data } = await client.models.list();
    const ids = data.map(m => m.id).filter(id => !/whisper|tts|guard|playai|orpheus|compound|prompt-guard/i.test(id));
    const rank = id => (/gpt-oss-120b/.test(id) ? 0 : /70b|maverick|scout/.test(id) ? 1 : /gpt-oss|llama|qwen|kimi/.test(id) ? 2 : 3);
    return ids.sort((x, y) => rank(x) - rank(y));
  } catch { return []; }
}

async function complete(client, model, messages) {
  const reasoning = /gpt-oss/.test(model);
  const completion = await client.chat.completions.create({
    model,
    messages: [{ role: "system", content: SYSTEM }, ...messages],
    temperature: 0.6,
    ...(reasoning ? { reasoning_effort: "low", max_completion_tokens: 800 } : { max_tokens: 220 })
  });
  const reply = completion.choices?.[0]?.message?.content?.trim();
  if (!reply) throw new Error("empty_reply");
  return reply;
}

export default async function handler(req, res) {
  // Health check: open /api/chat in a browser to see if the key is configured.
  if (req.method === "GET") {
    return res.status(200).json({ status: "ok", key_configured: Boolean(process.env.GROQ_API_KEY), model: workingModel || PREFERRED[0] });
  }
  if (req.method !== "POST") return res.status(405).json({ error: "method_not_allowed" });
  try {
    if (!process.env.GROQ_API_KEY) return res.status(500).json({ error: "GROQ_API_KEY missing" });

    // Only accept user/assistant turns from the client; the system prompt lives here.
    const incoming = Array.isArray(req.body?.messages) ? req.body.messages : [];
    const messages = incoming
      .filter(m => (m.role === "user" || m.role === "assistant") && typeof m.content === "string")
      .slice(-8)
      .map(m => ({ role: m.role, content: m.content.slice(0, 1000) }));
    if (!messages.length) return res.status(400).json({ error: "no_messages" });

    const client = new Groq({ apiKey: process.env.GROQ_API_KEY });
    let candidates = workingModel ? [workingModel, ...PREFERRED] : [...PREFERRED];
    let discovered = false, lastErr;
    for (let i = 0; i < candidates.length && i < 8; i++) {
      const model = candidates[i];
      try {
        const reply = await complete(client, model, messages);
        workingModel = model;
        return res.status(200).json({ reply, model });
      } catch (err) {
        lastErr = err;
        if (!isModelMissing(err)) throw err;
        if (model === workingModel) workingModel = null;
        if (i === candidates.length - 1 && !discovered) {
          discovered = true;
          candidates = candidates.concat((await discoverModels(client)).filter(id => !candidates.includes(id)));
        }
      }
    }
    throw lastErr;
  } catch (err) {
    console.error("API ERROR:", err);
    return res.status(500).json({ error: "server_error", status: err?.status, detail: String(err?.message || err).slice(0, 300) });
  }
}
