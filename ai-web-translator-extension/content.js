console.log("AI Extension content script loaded");

// === Styles ===
const PANEL_WIDTH = "300px";          // fixed pixel width looks better than %
const COLLAPSED_WIDTH = "40px";

// === Create the panel ===
const summaryContainer = document.createElement("div");
summaryContainer.id = "ai-summary-box";
Object.assign(summaryContainer.style, {
  position: "fixed",
  top: "0",
  right: "0",
  width: PANEL_WIDTH,
  height: "100vh",
  backgroundColor: "rgba(250, 250, 250, 0.95)",
  borderLeft: "1px solid #ddd",
  padding: "1rem 1rem 1rem 1.5rem",
  boxShadow: "-3px 0 8px rgba(0,0,0,0.15)",
  overflowY: "auto",
  zIndex: "999999",
  transition: "width 0.3s ease",
  fontFamily: "'Segoe UI', Tahoma, Geneva, Verdana, sans-serif",
  color: "#333",
  boxSizing: "border-box",
});

// === Collapse Button ===
const toggleButton = document.createElement("button");
toggleButton.innerText = "−";
Object.assign(toggleButton.style, {
  position: "absolute",
  top: "12px",
  left: "8px",
  width: "28px",
  height: "28px",
  border: "none",
  background: "#0078D7",
  color: "#fff",
  fontWeight: "bold",
  fontSize: "18px",
  borderRadius: "4px",
  cursor: "pointer",
  boxShadow: "0 2px 4px rgba(0,0,0,0.15)",
  transition: "background-color 0.2s ease",
});
toggleButton.title = "Collapse / Expand";
toggleButton.addEventListener("mouseenter", () => {
  toggleButton.style.backgroundColor = "#005a9e";
});
toggleButton.addEventListener("mouseleave", () => {
  toggleButton.style.backgroundColor = "#0078D7";
});

// === Summary Content ===
const summaryContent = document.createElement("div");
summaryContent.id = "summary-content";
Object.assign(summaryContent.style, {
  marginTop: "50px",
  fontSize: "14px",
  lineHeight: "1.5",
});

// Initial content
summaryContent.innerHTML = `<h2 style="margin-top: 0; font-weight: 600; font-size: 1.4rem;">Summary</h2><p>Loading summary...</p>`;

// === Append everything ===
summaryContainer.appendChild(toggleButton);
summaryContainer.appendChild(summaryContent);
document.body.appendChild(summaryContainer);

// === Get visible page text ===
const pageText = document.body.innerText;

// === Send text to backend for analysis ===
fetch("http://localhost:5000/api/analyze", {
  method: "POST",
  headers: { "Content-Type": "application/json" },
  body: JSON.stringify({ text: pageText }),
})
  .then((res) => res.json())
  .then((data) => {
    summaryContent.innerHTML = `
      <h2 style="margin-top: 0; font-weight: 600; font-size: 1.4rem;">Summary</h2>
      <p style="white-space: pre-wrap; min-height: 100px;">${data.summary || "No summary available."}</p>
      <hr style="margin: 1rem 0; border: none; border-top: 1px solid #eee;">
      
      <h3 style="margin-bottom: 6px;">Ask a question about this page:</h3>
      <textarea id="user-question" rows="3" style="
        width: 100%; 
        padding: 8px; 
        font-size: 14px; 
        border-radius: 5px; 
        border: 1px solid #ccc; 
        resize: vertical;
        box-sizing: border-box;
        font-family: inherit;
        transition: border-color 0.2s ease;
      " placeholder="Type your question here..."></textarea>
      <button id="ask-btn" style="
        margin-top: 8px;
        width: 100%;
        padding: 8px 0;
        background-color: #0078D7;
        color: white;
        font-size: 14px;
        border: none;
        border-radius: 5px;
        cursor: pointer;
        font-weight: 600;
        box-shadow: 0 2px 5px rgba(0,0,0,0.1);
        transition: background-color 0.3s ease;
      ">Ask</button>
      <div id="ai-answer" style="
        margin-top: 12px; 
        font-style: italic; 
        min-height: 50px;
        white-space: pre-wrap;
        font-family: 'Courier New', Courier, monospace;
        color: #444;
      "></div>
      <hr style="margin: 1rem 0; border: none; border-top: 1px solid #eee;">
      
      <h2 style="font-weight: 600; font-size: 1.4rem;">Translation</h2>
      <p style="white-space: pre-wrap; min-height: 60px;">${data.translation || "No translation available."}</p>
    `;

    chrome.runtime.sendMessage({ translation: data.translation });

    // Add button hover effect
    const askBtn = document.getElementById("ask-btn");
    askBtn.addEventListener("mouseenter", () => {
      askBtn.style.backgroundColor = "#005a9e";
    });
    askBtn.addEventListener("mouseleave", () => {
      askBtn.style.backgroundColor = "#0078D7";
    });

    // === Add event listener for Q&A ===
    document.getElementById("ask-btn").addEventListener("click", () => {
      const question = document.getElementById("user-question").value.trim();
      const summaryText = document.getElementById("summary-content").innerText;

      if (!question) {
        document.getElementById("ai-answer").innerText = "Please enter a question.";
        return;
      }

      document.getElementById("ai-answer").innerText = "Thinking...";

      fetch("http://localhost:5000/api/ask", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ question, context: summaryText }),
      })
        .then((res) => res.json())
        .then((data) => {
          document.getElementById("ai-answer").innerText = data.answer || "No answer found.";
        })
        .catch((err) => {
          document.getElementById("ai-answer").innerText = "Failed to get answer.";
          console.error("Q&A error:", err);
        });
    });
  })
  .catch((err) => {
    summaryContent.innerHTML = `<p style="color: red;">Failed to load summary.</p>`;
    console.error("Summary error:", err);
  });

// === Collapse logic ===
let collapsed = false;
toggleButton.addEventListener("click", () => {
  collapsed = !collapsed;
  if (collapsed) {
    summaryContainer.style.width = COLLAPSED_WIDTH;
    summaryContent.style.display = "none";
    toggleButton.innerText = "+";
  } else {
    summaryContainer.style.width = PANEL_WIDTH;
    summaryContent.style.display = "block";
    toggleButton.innerText = "−";
  }
});
