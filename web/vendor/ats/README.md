# ATS scanner

The résumé scanner from Éleve (`ba5eem/eleve`, `ats-scanner/src`, commit 2a196c1), copied here when
Éleve was retired (#288), and turned into TypeScript here on 2026-12-31. This is the copy to change;
the one in Éleve stays JavaScript. It is plain code with fixed rules: no AI, no network, the same answer every
time. Borderless uses `analyze()` from [`../../ats-worker.ts`](../../ats-worker.ts) to score a customized résumé.
Only the files `analyze.ts` needs are here; the command line, the scanner's own app and its tests stay in the Éleve repository.

- Code: MIT, see [LICENSE](LICENSE).
- `data/linguist.json`: from GitHub Linguist's `languages.yml`, MIT.
- `data/onet.json`: this product includes information from the O*NET 31.1 Database by the U.S.
  Department of Labor, Employment and Training Administration (USDOL/ETA), used under the
  [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/) licence. O*NET® is a trademark of USDOL/ETA. Éleve has modified some or all
  of this information. USDOL/ETA has not approved, endorsed or tested these modifications.
