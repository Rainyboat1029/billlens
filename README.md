# BillLens

BillLens is an AI-assisted spending review prototype for PSP002, Studio 8 / Group 16. It helps students explore an exported budgeting ledger, understand where their money went, and identify a possible spending category to review. It is a coursework prototype, not a banking service or financial advice.

## What it does

1. **Import** a supported JSON ledger by uploading, pasting, or loading the included sample.
2. **Review** spending totals, categories, transactions, and comparisons between months. The app replays supported event logs and calculates the figures in the browser.
3. **Consider a plan** with a spending pressure point, a weekly budget estimate, and suggested actions. Review the evidence and decide for yourself whether the suggestions fit your circumstances.

In AI mode, DeepSeek helps interpret category IDs and notes and drafts suggestions; the app calculates totals and checks certain model outputs. Classification and advice can still be wrong. Inspect individual transactions, low-confidence classifications, and the AI record before relying on a result.

## Try it

Open the **[live BillLens demo](https://rainyboat1029.github.io/billlens/)** in your browser, or run it locally:

```sh
python3 run.py
```

Python 3.7 or newer is required for the local launcher. It starts a local web server and opens the app in your browser; press Ctrl+C in the terminal to stop it. Alternatively, run `python3 -m http.server 8791` in this directory and open `http://localhost:8791/`. Opening `index.html` directly as a file can prevent the sample from loading.

1. Load the sample ledger or import a compatible JSON export.
2. Open Settings and set a monthly budget. The default is ¥3,500.
3. Choose **Run the rule-based version** to try the app without an API key, or enter your own DeepSeek API key to use AI mode.
4. Follow the three screens and inspect the transaction details and advice.

The [project poster](poster.html) and its [plain-text version](poster.txt) describe the same coursework project.

## API key and privacy

- No API key is included. AI mode requires your own DeepSeek API key, network access, and any applicable DeepSeek account credit or charges. A key is optional: the rule-based mode does not call the AI service, and its results are labelled accordingly.
- By default, the key is saved in your browser's `localStorage` so it can be reused. In Settings, you can uncheck **Remember the key** for the current session or clear a saved key. Browser storage is accessible to scripts running on the same site and to others with access to that browser profile; use a trusted device and do not commit a key to the repository.
- The ledger is parsed in the browser. In AI mode, the app sends category summaries and example notes to DeepSeek, and sends computed summaries for advice; it does not send the raw ledger file. Those summaries and notes may still reveal sensitive information. Review the provider's terms and privacy policy before using AI mode.
- The included demonstration ledger is synthetic. Use synthetic data for the coursework; do not upload real personal or financial records as part of the submission.

## Limitations

- This is a prototype built around a particular JSON export format; other formats may not work. It does not connect to a bank, read live payment data, or perform OCR.
- The app only sees transactions in the imported file. Results depend on the records supplied, the inferred amount unit, and category mapping; check the figures and low-confidence rows.
- AI output can vary, misclassify transactions, or give unsuitable advice. The rule-based version is a demonstration, not a substitute for an AI analysis or professional advice.
- The weekly amount is an estimate based on the monthly budget divided by 4.33; it does not account for every person's commitments or cash flow. The app cannot move money or arrange credit.

## Project files

- `index.html`, `styles.css`, `app.js` — browser interface and logic
- `data/ledger-0.json` — included sample ledger
- `tools/make_ledger.py` — synthetic sample generator
- `poster.html`, `poster.txt`, `screenshots/` — accompanying project poster and images
- `run.py` — optional local server

DeepSeek was used in developing the prototype and poster and is also used by the optional AI mode. The group reviewed and edited the outputs; the app is an educational demonstration.
