const express = require("express");
const cors = require("cors");
const axios = require("axios");
require("dotenv").config(); // Load .env first

// --- Debugging Env Vars ---
console.log("--- DEBUG: Checking Loaded Environment Variables ---");
["AZURE_TRANSLATOR_ENDPOINT", "AZURE_TRANSLATOR_KEY", "AZURE_TRANSLATOR_REGION",
 "AZURE_OPENAI_ENDPOINT", "AZURE_OPENAI_KEY", "AZURE_OPENAI_DEPLOYMENT"].forEach(v => {
  console.log(`${v}: ${process.env[v] ? "Loaded" : "MISSING"}`);
});
console.log("-------------------------------------------------");

// --- Validate Required Env Vars ---
const requiredEnvVars = [
  "AZURE_TRANSLATOR_KEY",
  "AZURE_TRANSLATOR_ENDPOINT",
  "AZURE_TRANSLATOR_REGION",
  "AZURE_OPENAI_ENDPOINT",
  "AZURE_OPENAI_KEY",
  "AZURE_OPENAI_DEPLOYMENT",
];
const missingEnvVars = requiredEnvVars.filter(v => !process.env[v]);
if (missingEnvVars.length > 0) {
  console.error("🔴 Missing env vars:", missingEnvVars.join(", "));
  process.exit(1);
}

// --- Config ---
const app = express();
app.use(cors());
app.use(express.json());
const PORT = 5000;

const TRANSLATOR = {
  key: process.env.AZURE_TRANSLATOR_KEY,
  endpoint: process.env.AZURE_TRANSLATOR_ENDPOINT.replace(/\/translator\/text\/v3\.0\/?$/, ""),
  region: process.env.AZURE_TRANSLATOR_REGION
};
const OPENAI = {
  endpoint: process.env.AZURE_OPENAI_ENDPOINT,
  key: process.env.AZURE_OPENAI_KEY,
  deployment: process.env.AZURE_OPENAI_DEPLOYMENT,
  apiVersion: "2023-05-15"
};

// --- Utility: Retry with exponential backoff ---
async function withRetry(fn, retries = 3, delay = 1000) {
  for (let i = 0; i < retries; i++) {
    try {
      return await fn();
    } catch (err) {
      const status = err.response?.status;
      if (status === 429 && i < retries - 1) {
        console.warn(`⚠️ Rate limited. Retrying in ${delay * (i + 1)}ms...`);
        await new Promise(r => setTimeout(r, delay * (i + 1)));
      } else {
        throw err;
      }
    }
  }
}

// --- Translator + Summarizer ---
app.post("/api/analyze", async (req, res) => {
  try {
    const { text } = req.body;
    if (!text) return res.status(400).json({ error: "Text is required" });

    // Step 1: Detect language
    const detectRes = await withRetry(() =>
      axios.post(
        `${TRANSLATOR.endpoint}/detect?api-version=3.0`,
        [{ Text: text }],
        {
          headers: {
            "Ocp-Apim-Subscription-Key": TRANSLATOR.key,
            "Ocp-Apim-Subscription-Region": TRANSLATOR.region,
            "Content-Type": "application/json"
          }
        }
      )
    );
    const detectedLang = detectRes.data[0].language;

    let translation;
    let textForSummary;

    if (detectedLang.toLowerCase() === "en") {
      // Already English
      translation = "⚠️ Text is already in English (no translation applied)";
      textForSummary = text; // Summarize original text
    } else {
      // Translate to English
      const translateRes = await withRetry(() =>
        axios.post(
          `${TRANSLATOR.endpoint}/translate?api-version=3.0&to=en`,
          [{ Text: text }],
          {
            headers: {
              "Ocp-Apim-Subscription-Key": TRANSLATOR.key,
              "Ocp-Apim-Subscription-Region": TRANSLATOR.region,
              "Content-Type": "application/json"
            }
          }
        )
      );
      translation = translateRes.data[0].translations[0].text;
      textForSummary = translation;
    }

    // Step 2: Summarize with OpenAI
    const summaryRes = await withRetry(() =>
      axios.post(
        `${OPENAI.endpoint}/openai/deployments/${OPENAI.deployment}/chat/completions?api-version=${OPENAI.apiVersion}`,
        {
          messages: [
            { role: "system", content: "You are a safe AI assistant. Summarize text into a concise paragraph without generating unsafe or harmful content." },
            { role: "user", content: textForSummary }
          ],
          max_tokens: 200,
          temperature: 0.5
        },
        { headers: { "api-key": OPENAI.key, "Content-Type": "application/json" } }
      )
    );

    const summary = summaryRes.data.choices[0].message.content.trim();

    res.json({ detectedLang, translation, summary });

  } catch (err) {
    const azureError = err.response?.data?.error;
    if (azureError?.code === "content_filter") {
      console.error("⚠️ Blocked by Azure content filter");
      return res.status(400).json({ error: "⚠️ Azure blocked the request due to content filter. Please rephrase your text." });
    }
    console.error("❌ Analyze Error:", err.response ? err.response.data : err.message);
    res.status(500).json({ error: "Failed to analyze text" });
  }
});

// --- Q&A Endpoint ---
app.post("/api/ask", async (req, res) => {
  try {
    const { question, context } = req.body;
    if (!question || !context) return res.status(400).json({ error: "Question and context are required" });

    const answerRes = await withRetry(() =>
      axios.post(
        `${OPENAI.endpoint}/openai/deployments/${OPENAI.deployment}/chat/completions?api-version=${OPENAI.apiVersion}`,
        {
          messages: [
            { role: "system", content: "You are an AI assistant. Answer only based on the provided context. Avoid unsafe or harmful content." },
            { role: "user", content: `Context: ${context}\n\nQuestion: ${question}` }
          ],
          max_tokens: 150,
          temperature: 0
        },
        { headers: { "api-key": OPENAI.key, "Content-Type": "application/json" } }
      )
    );

    const answer = answerRes.data.choices[0].message.content.trim();
    res.json({ answer });

  } catch (err) {
    const azureError = err.response?.data?.error;
    if (azureError?.code === "content_filter") {
      console.error("⚠️ Blocked by Azure content filter");
      return res.status(400).json({ error: "⚠️ Azure blocked the question due to content filter. Please rephrase." });
    }
    console.error("❌ Q&A Error:", err.response ? err.response.data : err.message);
    res.status(500).json({ error: "Failed to get AI answer" });
  }
});

app.listen(PORT, () => console.log(`🟢 Server running on http://localhost:${PORT}`));
