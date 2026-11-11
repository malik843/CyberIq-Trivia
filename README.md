# Identiko Cyber IQ

Small local team demo built with Next.js, TypeScript and Tailwind CSS.

## Run

Use Node.js 22.18+ (tested with Node 24).

```sh
npm install
npm run dev
```

Open http://localhost:3000. On Windows PowerShell, use `npm.cmd` if script execution policy blocks `npm`.

Enter a name, answer five scenarios with two minutes each, review the score and explanations, then restart. Expiry submits the current choice or records an unanswered question. Names and attempts exist only in memory and are cleared on restart or refresh.

Content uses the supplied build specification's Q01, Q03, Q02, Q04 and Q05 in that order. This is an educational demo; answer keys are bundled in the client.

## Verify

```sh
npm test
npm run lint
npm run build
npm run test:browser
```

Unit tests cover scoring, deadline transitions, duplicate submission and reset. Browser tests use installed Microsoft Edge, start the production build on port 3100, and cover keyboard use, timer expiry, restart and mobile/desktop overflow. Run the build before browser tests.
