import express from 'express';
import path from 'path';
import { fileURLToPath } from 'url';
import 'dotenv/config';
import { Analytics } from "@vercel/analytics/next"

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const app = express();
app.use(express.json());
app.use(express.static(path.join(__dirname, 'public')));
app.get('/', (_req, res) => res.sendFile(path.join(__dirname, 'index.html')));

const geminiKey = process.env.GEMINI_API_KEY;
const GEMINI_MODEL = 'gemini-2.5-flash';

const SYSTEM_PROMPT = `You are the multi-agent reasoning core of rootx, an incident intelligence platform for Site Reliability Engineers.

You simulate three specialized agents analyzing a production incident from raw logs:
- Log Agent: summarizes the pattern found in the logs (counts, error types)
- Root Cause Agent: pinpoints the exact cause, citing the specific log line/evidence
- Recovery Agent: recommends the fix at a high level

Respond with ONLY valid JSON, no markdown fences, no preamble, matching exactly this shape:
{
  "log_agent": "one sentence, may include a bolded number like <i>1,420 logs</i>",
  "root_cause_agent": "one to two sentences pinpointing the exact cause, citing evidence",
  "recovery_agent": "one sentence recommending the fix approach",
  "confidence": <integer 70-99>,
  "fix_script": "2-4 lines of realistic shell/kubectl commands, newline separated, no markdown fences",
  "postmortem": {
    "what": "2-3 sentences: what happened",
    "why": "1-2 sentences: root cause",
    "resolution": "1-2 sentences: how it was fixed",
    "prevention": "1-2 sentences: how to prevent recurrence"
  }
}`;

app.post('/api/analyze', async (req, res) => {
  const { scenarioName, logs } = req.body || {};
  if (!logs || !Array.isArray(logs)) {
    return res.status(400).json({ error: 'logs array required' });
  }
  if (!geminiKey) {
    return res.status(503).json({ error: 'Live AI is not configured; use simulated mode' });
  }

  const logText = logs.map(l => `${l.t} [${l.lvl}] ${l.msg}`).join('\n');

  try {
    const response = await fetch(
      `https://generativelanguage.googleapis.com/v1beta/models/${GEMINI_MODEL}:generateContent?key=${geminiKey}`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          systemInstruction: { parts: [{ text: SYSTEM_PROMPT }] },
          contents: [{
            role: 'user',
            parts: [{ text: `Incident: ${scenarioName || 'Unnamed incident'}\n\nRaw logs:\n${logText}\n\nAnalyze this as the three agents and return the JSON.` }]
          }],
          generationConfig: { responseMimeType: 'application/json' }
        })
      }
    );
    if (!response.ok) {
      throw new Error(`Gemini API returned ${response.status}`);
    }
    const data = await response.json();
    const raw = data.candidates?.[0]?.content?.parts?.[0]?.text || '{}';
    const parsed = JSON.parse(raw);
    res.json({ source: 'live', ...parsed });
  } catch (err) {
    console.error('Gemini call failed:', err.message);
    res.status(502).json({ error: 'AI analysis failed', detail: err.message });
  }
});

app.get('/api/health', (req, res) => {
  res.json({ ok: true, hasKey: !!process.env.GEMINI_API_KEY });
});

const PORT = process.env.PORT || 3000;
app.listen(PORT, () => console.log(`rootx backend running on port ${PORT}`));