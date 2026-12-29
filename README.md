# Invoice to spreadsheet

Reads invoices (PDF, scan or photo), puts the data in Excel or CSV, and marks every value a person should check.

## Why the results can be checked

The AI only copies values, each with the exact words it copied from. Ordinary code then decides what to trust:

- Is the value really in the document?
- Do the lines, subtotal, discount, shipping, tax and total add up?
- Could a date such as 03/04/2026 mean two things? Is "$" US, Canadian or Australian?
- Is anything important missing?

A scan has no text to compare with, so its names and dates are shown as "Compare with picture", not "Confirmed".

## Run it

You need Node.js 20.11 or newer and a free Groq API key.

1. `npm install`
2. Copy `.env.example` to `.env` and add your key as `LLM_API_KEY`
3. `npm run evaluate` reads the 6 sample invoices, compares them with the right answers and saves the results for the demo
4. `npm run dev`, then open http://localhost:3000

`npm run evaluate` can pause for a minute when it reaches Groq's limit. It continues by itself.

## Put it online (Vercel)

1. Run `npm run evaluate` first and commit the files in `data/recorded`. Visitors can then open samples without using your AI quota.
2. Import the repo in Vercel and add the variables from `.env.example`.
3. Public uploads stay **off** until `UPSTASH_REDIS_REST_URL` and `UPSTASH_REDIS_REST_TOKEN` are set, because the daily limits need a shared counter.

## Limits

- 4 MB per file, 5 pages, or 2 pages when scanned
- Files are not saved by this app, but they are sent to the AI provider to be read
- The 6 samples are fictional and were made for this project. Real invoices vary much more, so test with a client's own documents before quoting an accuracy.

## Checks

`npm run check:redis` tests the Upstash values in `.env`. `npm test` runs without any keys. `npm run typecheck` and `npm run build` cover the rest.
