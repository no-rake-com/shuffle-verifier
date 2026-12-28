# NR Poker shuffle verifier

This repository contains the browser software that checks a shuffle and the cards dealt to a participating player. It includes the verifier, public verification keys, build configuration and tests. The table UI, dealer and proof generator run separately.

## What happens at the table

Turn on **Shuffle Verification** for your current table connection where available. The browser performs the checks automatically for hands it observes from preparation. On a new connection, turn the option on again.

1. Before the deal, the client keeps the server’s commitment and contributes fresh randomness. It checks that its contribution appears in the agreed list. For signed preparations it also verifies the participants’ signatures.
2. The server supplies a zero-knowledge proof. The browser checks it against the saved hand data and a public verification key bundled with the client. The proof covers the shuffle of the whole deck.
3. The browser checks your cards and the community cards it observes against their assigned positions in that deck. The verifier does not receive the information needed to open other players’ private cards.
4. A successful check produces a brief verification notice. A missing notice does not establish an invalid deal. For example, a reload can lose the original commitment needed for the check.

For a published hand, **Public record** in the notice links to that hand’s record. The record page checks signatures and contributions. To compare the published record with what your client saw, match the table, hand and shuffle attempt, then compare the signed data against the entry labeled **Signed value for manual public comparison** in your browser console. This comparison is separate from automatic deal verification.

Verification covers the observed shuffle and card positions. It cannot guarantee that a dealer completes every preparation. The circuit has not undergone an independent cryptographic audit.

## Build and test

Use Node.js 20.19 or a compatible newer version with npm. From the repository root, run

```sh
npm ci --ignore-scripts
npm test
```

The test command builds the browser bundle first. To build without testing, run `npm run build`. The output is `dist/private-shuffle-v2.js`. The tests use local fixtures and need no player account, signing credentials or live table.

The reference build of this snapshot with Node.js 20.19.4 and esbuild 0.25.10 has SHA-256 `d0e754fd23496a9492e82eaf91cf174ee88166c1a81366cc83f1f8a125c30ea7` with LF line endings. The version served by a site may change over time.

## Source files

- [Browser integration](browser-entry.js) connects the verifier to table events and displays successful results.
- [Session checks](session.cjs) track each attempt, deal, board and proof.
- [Protocol](protocol.cjs) and [public records](public-record.cjs) handle commitments, signatures and public addresses.
- [Verifier](verifier.cjs) checks the proof and disclosed cards. [Legacy support](legacy-plonk-verifier.cjs) handles earlier proof formats.
- [Tests](test) exercise synthetic hands, missing observations, retries and result visibility.

## Further reading

[Player guide](https://no-rake.com/shuffle-verification/user-guide.html) · [White paper](https://no-rake.com/shuffle-verification/whitepaper.html) · [Example public hand record](https://no-rake.com/shuffle-record/public-example/0123456789abcdef0123456789abcdef-1/0)

## License

GPL-3.0. See [COPYING](COPYING) and [third-party notices](THIRD_PARTY_NOTICES).
