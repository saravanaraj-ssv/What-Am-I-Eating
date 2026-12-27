# What Am I Eating

[![License: MIT](https://img.shields.io/badge/License-MIT-emerald.svg)](LICENSE)
[![React](https://img.shields.io/badge/React-19-61DAFB?logo=react&logoColor=white)](https://react.dev)
[![TypeScript](https://img.shields.io/badge/TypeScript-7-3178C6?logo=typescript&logoColor=white)](https://www.typescriptlang.org)
[![Vite](https://img.shields.io/badge/Vite-8-646CFF?logo=vite&logoColor=white)](https://vite.dev)
[![Tailwind CSS](https://img.shields.io/badge/Tailwind_CSS-4-06B6D4?logo=tailwindcss&logoColor=white)](https://tailwindcss.com)
[![Gemini API](https://img.shields.io/badge/Powered%20by-Gemini-4285F4?logo=google&logoColor=white)](https://ai.google.dev)

<p align="center">
  <a href="https://github.com/saravanaraj-ssv/What-Am-I-Eating/releases/download/v1.0.0/what-am-i-eating-demo-60s.mp4">
    <img src=".github/demo-preview.gif" alt="What Am I Eating — 60-Second Promo Preview" width="760" />
  </a>
</p>
<p align="center">
  <a href="https://github.com/saravanaraj-ssv/What-Am-I-Eating/releases/download/v1.0.0/what-am-i-eating-demo-60s.mp4"><strong>▶️ Watch the full 60-second promo video (with sound)</strong></a>
</p>

A privacy-first food awareness web app that identifies packaged products, fresh produce, snacks, and meals, checks them against your personal health profile, family history, and recorded health readings, and reads guidance aloud in **English, Tamil, Hindi, Telugu, Malayalam, or Kannada**.

## Why I Built This

I'm not a professional developer—I built **What Am I Eating** because understanding what's actually in our food can help prevent and manage many everyday health issues. I'm sharing it openly so anyone can use it for free, and so developers and nutrition enthusiasts can help improve it and make it even better.

## Key Features

- **Live Food Scanner & Manual Lookup** — Scan with your webcam, upload a photo, or search by product name or barcode across an **8,100+ local nutrition catalog** (IFCT 2017, INDB, Open Food Facts, and USDA FoodData Central) with live fallback.
- **Genetic Awareness** — List conditions that run in your family (e.g., Thyroid, Type 2 diabetes, High blood pressure, Heart disease, PCOS, Kidney stones, Gout, Celiac, Fatty liver, Lactose sensitivity, Migraine, Acid reflux/IBS, or custom entries) to view trigger foods to avoid, healthier swaps, and automatic scan alerts.
- **Expanded Health Profile & Vitals** — Optionally record HbA1c, fasting & post-meal blood sugar, blood pressure, total & LDL cholesterol, thyroid TSH, uric acid, weight, and height (auto BMI). Elevated readings automatically tighten sugar, sodium, cholesterol, thyroid, and uric acid alerts.
- **Hidden Ingredient & Label Claim Alerts** — Flags disguised sugars, sodium additives, trans fats, and misleading front-label claims (such as "zero added sugar" products containing sucrose or glucose syrup).
- **Rank 8+ Foods** — Compare a basket of groceries, fruits, or snacks sorted from best match to avoid.
- **Family Member Profiles (1-Tap Switcher)** — Store up to **8 local profiles** (you, kids, spouse, parents) on one device and switch in a single tap.
- **Serving-Size Slider & Daily Meter** — Slide your real portion (`0.25×`–`3×` or `50 g`–`200 g`) to scale all macros, then tap **"I ate this"** to track daily sugar (`25 g` guide) and sodium (`2000 mg` guide) privately on your device.
- **Safer Swaps** — Automatic allergy-safe, higher-scoring alternatives from the Indian food catalog whenever a food triggers a `caution` or `avoid` alert.
- **Spoken Feedback (6 Languages)** — Neural voice guidance in **English, Tamil, Hindi, Telugu, Malayalam, and Kannada** with calm **Professional** and playful **Funny** styles via Edge TTS.
- **Installable PWA** — Add straight to your Android or iPhone home screen from the browser.

## Tech Stack

- **Frontend:** React 19, TypeScript, Vite, Tailwind CSS 4, Lucide Icons
- **Vision & AI:** Google Gemini (`@google/genai`), MediaPipe Tasks Vision, TensorFlow.js (`coco-ssd`)
- **Backend:** Express, `tsx`, Edge TTS (`msedge-tts`)
- **Storage:** Browser `localStorage` (zero server-side user database)

## Privacy

- All profile settings, allergies, family history, health readings, basket items, and scan history are stored **locally in your browser** (`localStorage`).
- No user accounts or server-side databases are required.
- Use **Profile → Clear profile & all data** at any time to wipe everything from your device.

## Getting Started

1. **Install dependencies** (uses `bun.lock` if you run `bun install`, or `npm install` works too)
   ```bash
   bun install
   # or
   npm install
   ```

2. **Configure environment variables**
   Copy `.env.example` to `.env` and add your Gemini API key:
   ```bash
   cp .env.example .env
   ```
   Set `GEMINI_API_KEY` in `.env` (kept strictly server-side; never commit `.env`). Optionally set `USDA_FDC_API_KEY` to avoid the rate-limited public `DEMO_KEY` fallback.

3. **Run in development**
   ```bash
   npm run dev
   ```
   Open `http://localhost:3000`.

4. **Build & run for production**
   ```bash
   npm run build
   npm start
   ```

## Deploy Your Own Copy

You can run your own live copy of What Am I Eating without installing anything on your computer. You will need a free [Google Gemini API key](https://aistudio.google.com/apikey) — keep it private and never commit it to GitHub. A free `USDA_FDC_API_KEY` is optional; without one, USDA lookups use a rate-limited public demo key.

### Option 1: Render (one click with the blueprint)

This repository includes a [`render.yaml`](render.yaml) blueprint, so Render already knows how to build and start the app.

1. Fork this repository to your own GitHub account.
2. Sign in to [Render](https://render.com) and choose **New → Blueprint**.
3. Connect your fork and select it. Render reads `render.yaml` automatically.
4. When prompted, paste your `GEMINI_API_KEY` (and optionally your `USDA_FDC_API_KEY`).
5. Click **Apply** and wait for the first deploy to finish, then open the service URL Render gives you.

### Option 2: Railway

1. Fork this repository to your own GitHub account.
2. Sign in to [Railway](https://railway.app), choose **New Project → Deploy from GitHub repo**, and select your fork.
3. In the service **Variables** tab, add `GEMINI_API_KEY` (and optionally `USDA_FDC_API_KEY`).
4. If Railway asks for commands, use build command `npm install && npm run build` and start command `npm start`. The server listens on the `PORT` Railway provides.
5. In **Settings → Networking**, generate a public domain and open it.

Your health profile and scan history stay in your own browser (`localStorage`), exactly as described under [Privacy](#privacy) — deploying your own copy does not create a server-side database.

## Scripts

| Command | Description |
| --- | --- |
| `npm run dev` | Start Express + Vite dev server on port 3000 |
| `npm run lint` | Type-check with TypeScript (`tsc --noEmit`) |
| `npm run build` | Build frontend bundle to `dist/` |
| `npm start` | Run production server |
| `npm test` | Run unit tests |

## Contributing

Contributions, bug reports, and feature ideas are welcome! Feel free to open an issue or submit a pull request.

## License

Licensed under the [MIT License](LICENSE).

## Disclaimer

For general nutritional awareness only. Not medical advice, genetic diagnosis, or a substitute for guidance from a qualified clinician or registered dietitian.
