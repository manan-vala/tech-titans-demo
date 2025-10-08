import express from "express";
import cors from "cors";
import dotenv from "dotenv";

dotenv.config();
const {
  OPENAI_API_KEY,
  SERVER_API_KEY: EXPECTED_SERVER_API_KEY,
  PORT = 5173,
} = process.env;

if (!OPENAI_API_KEY) {
  console.error("Missing OPENAI_API_KEY in .env");
  process.exit(1);
}

const app = express();

// CORS: in dev allow all, in prod restrict to your extension origin(s)
app.use(
  cors({
    origin: (origin, callback) => {
      // Allow requests with no origin (e.g. curl, extensions) OR explicit allow
      if (!origin) return callback(null, true);
      // Example: to allow only your extension, add "chrome-extension://<your-extension-id>" here
      const allowed = [
        /* "chrome-extension://<EXT_ID>" */
      ];
      if (allowed.includes(origin)) return callback(null, true);
      // fallback: allow all in dev
      return callback(null, true);
    },
  })
);

app.use(express.json({ limit: "8kb" }));

// Basic API key check from extension (optional but recommended)
function checkServerApiKey(req, res, next) {
  const clientKey = req.header("x-server-api-key");
  if (!EXPECTED_SERVER_API_KEY) return next(); // if not configured, skip
  if (!clientKey || clientKey !== EXPECTED_SERVER_API_KEY) {
    return res.status(401).json({ error: "Unauthorized" });
  }
  next();
}

/**
 * POST /api/convert
 * body: { text: string, tone?: string }
 */
// inside app.post("/api/convert", ...)
app.post("/api/convert", checkServerApiKey, async (req, res) => {
  try {
    const { text, tone = "formal" } = req.body || {};
    if (!text || typeof text !== "string" || text.trim().length === 0) {
      console.warn("Bad request: no text");
      return res.status(400).json({ error: "No text provided" });
    }

    console.log("Received request to convert. text:", text.slice(0, 200));

    const prompt = `Convert the following text into a ${tone} tone. Preserve meaning and keep it roughly similar length unless necessary.\n\nText:\n${text}`;

    const openaiResp = await fetch(
      "https://api.openai.com/v1/chat/completions",
      {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${OPENAI_API_KEY}`,
        },
        body: JSON.stringify({
          model: "gpt-3.5-turbo",
          messages: [
            {
              role: "system",
              content:
                "You are a helpful assistant that rewrites text in different tones when asked.",
            },
            { role: "user", content: prompt },
          ],
          max_tokens: 800,
          temperature: 0.2,
        }),
      }
    );

    if (!openaiResp.ok) {
      const errText = await openaiResp.text();
      console.error("OpenAI API returned error:", openaiResp.status, errText);
      return res
        .status(502)
        .json({ error: "OpenAI API error", details: errText });
    }

    const payload = await openaiResp.json();
    const converted = payload?.choices?.[0]?.message?.content;
    if (!converted) {
      console.error(
        "No assistant message in OpenAI payload:",
        JSON.stringify(payload).slice(0, 1000)
      );
      return res.status(500).json({ error: "No response from model", payload });
    }

    const textOut = converted.trim();
    console.log("Converted text (preview):", textOut.slice(0, 200));
    // return both keys so client compat is broad
    return res.json({ success: true, converted: textOut, formalText: textOut });
  } catch (err) {
    console.error("Server error in /api/convert:", err);
    return res
      .status(500)
      .json({ error: "Server error", details: String(err) });
  }
});

app.listen(PORT, () => {
  console.log(`Server listening on port ${PORT}`);
});
