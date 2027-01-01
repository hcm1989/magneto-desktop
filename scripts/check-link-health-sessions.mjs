#!/usr/bin/env node
/**
 * CI (v1.142): desktop Sabretooth Link Sessions disclosure.
 * Rows DLSS1-DLSS22. Plain and TZ=America/Los_Angeles end "21/21 PASS, DLSS22 SKIP".
 * --post-build ends "22/22 PASS". --only=DLSSn runs one row. --root=<dir> runs
 * against another tree. --fail-on-main (needs --root) runs DLSS1, DLSS2, DLSS11,
 * DLSS13, DLSS16 only. --mutants kills M1..M33 on a scratch copy.
 * Built-ins only. Loopback only. Fixtures are verbatim magneto-api 242b1cea bodies.
 */
import crypto from "node:crypto";
import fs from "node:fs";
import http from "node:http";
import os from "node:os";
import path from "node:path";
import vm from "node:vm";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";

function stopIfAncestorEnv(start) {
  let dir = path.resolve(start || process.cwd());
  for (;;) {
    if (fs.existsSync(path.join(dir, ".env"))) {
      console.log("STOP: ancestor .env present");
      process.exit(1);
    }
    const parent = path.dirname(dir);
    if (parent === dir) break;
    dir = parent;
  }
}
stopIfAncestorEnv(process.cwd());

const HERE = path.dirname(fileURLToPath(import.meta.url));
const REPO = path.resolve(path.join(HERE, ".."));
const ARGV = process.argv.slice(2);
const POST = ARGV.includes("--post-build");
const ONLY = (ARGV.find((a) => a.startsWith("--only=")) || "").slice(7).split(",").filter(Boolean);
const ROOT_ARG = (ARGV.find((a) => a.startsWith("--root=")) || "").slice(7);
const FAIL_ON_MAIN = ARGV.includes("--fail-on-main");
const MUTANTS = ARGV.includes("--mutants");
const FAIL_ON_MAIN_ROWS = ["DLSS1", "DLSS2", "DLSS11", "DLSS13", "DLSS16"];
const DUMMY = "dummy-v1142-not-a-token";
const RUST_TOKEN = "t-link-health-sessions";
const PIN = "242b1cea519911dab6e2e47ccd682fbd854ee69e";
const ROWS = ["DLSS1","DLSS2","DLSS3","DLSS4","DLSS5","DLSS6","DLSS7","DLSS8","DLSS9","DLSS10","DLSS11","DLSS12","DLSS13","DLSS14","DLSS15","DLSS16","DLSS17","DLSS18","DLSS19","DLSS20","DLSS21","DLSS22"];
const FIXTURES = ["01_cold_start_empty","02_baseline_online_only","03_three_sessions_newest_first","04_limit_truncated","05_narrow_window","06_open_session_in_progress","07_baseline_started_not_complete","08_api_gap_not_complete","09_unauthorized_missing_header","10_unauthorized_invalid_token"];
const FIXTURES_200 = ["01_cold_start_empty","02_baseline_online_only","03_three_sessions_newest_first","04_limit_truncated","05_narrow_window","06_open_session_in_progress","07_baseline_started_not_complete","08_api_gap_not_complete"];
const FIXTURE_BYTES = {
  "01_cold_start_empty": 688,
  "02_baseline_online_only": 709,
  "03_three_sessions_newest_first": 1245,
  "04_limit_truncated": 1062,
  "05_narrow_window": 879,
  "06_open_session_in_progress": 1326,
  "07_baseline_started_not_complete": 710,
  "08_api_gap_not_complete": 710,
  "09_unauthorized_missing_header": 52,
  "10_unauthorized_invalid_token": 26,
};
const FIXTURE_SHA = {
  "01_cold_start_empty": "4ca7f9f62301e6ba27a3de72bbe8013798440df634556d0ff48abc00f9b2a987",
  "02_baseline_online_only": "2cf09e74a00fc4aac4b37bf2e52a1782acf41b3a18848c48072e8977a7085e21",
  "03_three_sessions_newest_first": "1057977212fa43cb6f525953ce85f5d87eaf3d97dd206c958158fa902a2f0a9f",
  "04_limit_truncated": "c8b3c49a795a60b17633b1d46f1b885e4042698849faa4c588246d2bfa02d52a",
  "05_narrow_window": "238ce171666181f851dc8716d171ee0f28e95bb9a8d26de1a67f36e8bb8089da",
  "06_open_session_in_progress": "e38cd61c907eab0001146b893ca5715af7256b136a13b1be68b7e759474bcc02",
  "07_baseline_started_not_complete": "2990a8f99c28fb12e3a05e33f22adc05257defceeb6b8aea1fe053221665746e",
  "08_api_gap_not_complete": "c701e2d6db8d6ac475c1b008c12a561a9fab4e50bfa22678de053161cc5861d4",
  "09_unauthorized_missing_header": "a10d58061396f366e40ef4525d28c11882b6fbaea2495b272fe1d47195dd75ef",
  "10_unauthorized_invalid_token": "947442391553f0f9e3112e6cf5ffe068350ca91d21705b4dd9b4c9b2d984061f",
};
const WANT_QUERY = {
  "01_cold_start_empty": [86400, 200],
  "02_baseline_online_only": [86400, 200],
  "03_three_sessions_newest_first": [86400, 200],
  "04_limit_truncated": [86400, 2],
  "05_narrow_window": [100, 200],
  "06_open_session_in_progress": [86400, 200],
  "07_baseline_started_not_complete": [86400, 200],
  "08_api_gap_not_complete": [86400, 200],
};
const SUMMARY_EXACT = {
  "01_cold_start_empty": "Sabretooth link sessions \u00b7 waiting for first Sabretooth status",
  "02_baseline_online_only": "Sabretooth link sessions \u00b7 0 complete in 24 h",
  "03_three_sessions_newest_first": "Sabretooth link sessions \u00b7 3 complete (last 4.8 s \u00b7 med 20.0 s \u00b7 max 50.0 s)",
  "04_limit_truncated": "Sabretooth link sessions \u00b7 3 complete (last 4.8 s \u00b7 med 20.0 s \u00b7 max 50.0 s) \u00b7 showing 2 of 3",
  "05_narrow_window": "Sabretooth link sessions \u00b7 1 complete (last 4.8 s \u00b7 med 4.8 s \u00b7 max 4.8 s)",
  "06_open_session_in_progress": "Sabretooth link sessions \u00b7 3 complete (last 4.8 s \u00b7 med 20.0 s \u00b7 max 50.0 s) \u00b7 open 30.0 s",
  "07_baseline_started_not_complete": "Sabretooth link sessions \u00b7 0 complete in 24 h",
  "08_api_gap_not_complete": "Sabretooth link sessions \u00b7 0 complete in 24 h",
};
const SHOTS_AGG = "5bbf7724b02d1dd1394e15a4b7e492b0512386ec2609f567dc743dd8fa28f94b";
const RFC1918 = /\b(?:10(?:\.\d{1,3}){3}|192\.168(?:\.\d{1,3}){2}|172\.(?:1[6-9]|2\d|3[0-1])(?:\.\d{1,3}){2})\b/;
const TOPIC_PREFIX = "q" + "e/";
const RED_AMBER = /#(?:fca5a5|ef4444|dc2626|f0d78c|f59e0b|fbbf24|b45309|d97706)\b/i;
const TARIFF = /0\.1638|0\.2833/;
const SLOT_LINES = [
  "      </section>",
  "",
  "      <!-- v1.142: read-only Sabretooth link-health sessions disclosure \u2014 own 30 s chain; display only -->",
  '      <details id="sabretooth-link-sessions" data-link-health-sessions="1"><summary>Sabretooth link sessions \u00b7 loading\u2026</summary><div class="ls-body"></div></details>',
  "",
  "      <section>",
  "        <h2>Sabretooth DHT</h2>",
];
const FROZEN = {
  ".env.example": "54ed5c6c970a066cb8a8364291bac6544454291e956c7d6f153657b2e4e02c65",
  ".gitignore": "73db85c0a07cc4a61b542b1020c4a99941c3443d93ed2da79e632a4b93d4e546",
  "docs/v1100-prove-steps.md": "dcce45995862ec09bb733dd01743382412de1a6b832a0eb42cfac6e8a26f9f56",
  "docs/v1103-prove-steps.md": "66c963a4676cdf6cad2676593b674b9318d98187e932f0eec5822ff39fd8ce61",
  "docs/v1106-prove-steps.md": "9b232233c78d0474d6a1eac745ef0bd3194617343ad338e8dab451d67153206b",
  "docs/v1109-prove-steps.md": "042be488f19065a2e91fb0c2dd115a437fb32984db7b5fd032a5b87ed2ac5067",
  "docs/v1112-prove-steps.md": "eab977fd58d8f1b9b7f8d308d3979e9547fa867f209426947155d539d08e5372",
  "docs/v1118-prove-steps.md": "254081e257dc12d266930d1e113708320688624c4dc6d96f612fc5302d9632cd",
  "docs/v1121-prove-steps.md": "385e77438e2fd6a0ce2b0d63a7caedbf2b30f4d6285f8bbebda14e86a064d495",
  "docs/v1124-prove-steps.md": "aafd6d4e97e8f51a7947c548921a1ee010576e7d9b6d616941f7a7733bfacc5a",
  "docs/v1127-prove-steps.md": "924e769c56f1998f2b1294fd8aa85624f67557097c45113bc54a9afe83d5c4a4",
  "docs/v1130-prove-steps.md": "eadedae43c83b6270df34f0a023736be131e00d2d6baead3e99ec5d11db2f821",
  "docs/v156-prove-steps.md": "4f4ac940344c85206ec0538c168e787e6ee20cc37cdbb8cbac20ca97ca45756b",
  "docs/v160-prove-steps.md": "1f287c93a758fb98d77de58d6494dcae7de4f457f822d07434dc3e4c0183b933",
  "docs/v163-prove-steps.md": "afc4051c1401205a905b8e71f70e195f64248afbe6d58055a13a85fcba5571ea",
  "docs/v166-prove-steps.md": "3b7bae3fee882daee481d1311777b85016228925bdbb8ebb751289f238e969c0",
  "docs/v169-prove-steps.md": "5b305d1c137840d1921e2a703c6fb934504e8c6611526d8f15b3493ca6d378eb",
  "docs/v173-prove-steps.md": "5dc61a85ca002d359a7a18648740f1630a50d9e9b74ce60f5bb3f6b06e678eab",
  "docs/v175-prove-steps.md": "ec9df070cd96abc6e111d6641950bfeac6dfaf1dc50c9c3fcaadcdcd347d8b34",
  "docs/v176-prove-steps.md": "75e846a8a9d343972913059b1ade3f15dd940d5578102f01dc2ef89e57e9871b",
  "docs/v178-prove-steps.md": "85b3da81943c5fa12eb716c151c5f71cce3d02923d1ca6282530f756d37a5969",
  "docs/v182-prove-evidence.md": "a4209e00b05543ddf474eeb94033af9ebdf6029257cb913cf8ae968b03484e6c",
  "docs/v182-prove-steps.md": "ec8bc5c208f4d2f615d9cbe5ed07fbc797604989d0b28a9f0f2f624a3031d1e3",
  "docs/v185-prove-steps.md": "4c88a58ea526d06c3bcb3db9edeec547ac2d2e48f77245954ebbc5607c0c8e9a",
  "docs/v191-prove-steps.md": "05852384cd3d96c726705a9b72105f6baab8151d94295a90071ad3197c6267a4",
  "docs/v197-prove-steps.md": "69fe7265b13b91c8d6521035ff0dd42553512a5b8b41c430ad2904b4d2be1ac6",
  "rust-toolchain.toml": "9cbde07377abdce69bc9580adb0315d52e2a09d6494a2005550a7e6733d9688b",
  "scripts/check-eurh.mjs": "6e72ad21583ee78939f9bd408d5427946964795ae3043cb35a2c399690f7a2f6",
  "scripts/check-friendly-errors.mjs": "3deca4427848fb689daeb2817cfcdd9a318452833cb40d9392855a3ca8a0be37",
  "scripts/check-groups.mjs": "fa174c97a5026cbf5e81635eb80459c682f63b67b79142e431582a9660f066d1",
  "scripts/check-state-persist.mjs": "5ae407d9102eb6212c2e4bd2c603d27ffeeb6189c9d77dfa6e1ca8a73e9c6ea1",
  "scripts/check-title-version.mjs": "219d1c06d4710dcabb4a896579bce55d51655ee348f31b73242bf7735c9b9f9d",
  "scripts/fake-magneto-api-v1100.mjs": "854fa4f79011c90464a9fa2061e9d55e7431b9100d1f5e88042ca4cd4d439f10",
  "scripts/fake-magneto-api-v1103.mjs": "36ad984e0777e5ba56d88bb8dd58d26cb471162f5272c4d75c721cb18fd6507c",
  "scripts/fake-magneto-api-v1106.mjs": "31175f3d3f95ab06c09fdc7fc8d0457ac074af8e1a671b1b1e9955b61fe632d8",
  "scripts/fake-magneto-api-v1109.mjs": "0f6092c9717b90cade635be2666ee52d299a0c350393965d36572f81ac61afd4",
  "scripts/fake-magneto-api-v1112.mjs": "97f0ac12bf4a4ca2a9ec2928a168f7f11d665fa873b93d7d33a18b71f7d55cc9",
  "scripts/fake-magneto-api-v1118.mjs": "2c4d23b19c28e1135340eb9b209a7d02d6aaae75d024cc79b8017041ad56c5f8",
  "scripts/fake-magneto-api-v1121.mjs": "13cf00c9519461f707845c3f9a8a73db880e41dbf3d3f3fbe138d4070897ce2c",
  "scripts/fake-magneto-api-v1124.mjs": "913c2756024a90a19f833c53e82edd4348b01ac10ebc3336c037a47a7e82c61e",
  "scripts/fake-magneto-api-v1127.mjs": "c93565a3b0828a36e00ea3b1f2e0ecab2ef0015d6b274a70ee8f36ff9f08af3f",
  "scripts/fake-magneto-api-v1130.mjs": "01a6b00ef7769309570f25a9489c983851109456dffcccb3c23bffc50d30243e",
  "scripts/fake-magneto-api-v1133.mjs": "8329c1f1d85834ea73909ff0ba14d0a0a10cccf56e5e2168d9a7a5a923c86ead",
  "scripts/fake-magneto-api-v1136.mjs": "780c03d917aa843106e01ba1f2f456ed12d76edbd0f54e33e9024c69c7547062",
  "scripts/fake-magneto-api-v1139.mjs": "23b839d4dff4569782ff7d628beee061b770be1207e800dab38e412573396af2",
  "scripts/fake-magneto-api-v152.mjs": "ae6b52efbdcdef8feada4506ea9d99135d66dff5af93c1a6fe37b1c5de9a36b1",
  "scripts/fake-magneto-api-v156.mjs": "7e8098b4992f1291cdc5d41aa60089ea0becdec074af7d695e7bc066d1719b26",
  "scripts/fake-magneto-api-v160.mjs": "9a4cb2d80ddef69f40479c4752b6594754ed08ad5be7389303bef6581d9e5131",
  "scripts/fake-magneto-api-v163.mjs": "900ec34d967ef4890b11501be697d6f0ba7dc1c4bbfe854429bcb85969b3ec6d",
  "scripts/fake-magneto-api-v166.mjs": "7642613fc908c8c3be7dea591df5bface9aa4ef3096ae8410ad55186a05199a5",
  "scripts/fake-magneto-api-v169.mjs": "fa95d7b535f528cc736809d421a7828e4fc150c08870b1c0330bdb656f84ca96",
  "scripts/fake-magneto-api-v173.mjs": "15a4df670056b7e0bdeefe326b7e7e2c2415917ae880152d62db188d70f2ae09",
  "scripts/fake-magneto-api-v175.mjs": "bce211e666d01132a1eae81eb316e2f4890c0e421470c828df2f719b1438d550",
  "scripts/fake-magneto-api-v178.mjs": "bc055b10090f2fffced807209161d77f4281ccd6db3e66004a862af68af86f1e",
  "scripts/fake-magneto-api-v182.mjs": "afb3aab72dcf0df08b0c9efa4c994aa64a3a3c3cebc5cc76a7c2ff4a5ea333ee",
  "scripts/fake-magneto-api-v185.mjs": "9a63b713ed12cc750c585e4afa31c70a5dd2398e4425cc646829a0b94313298f",
  "scripts/fake-magneto-api-v188.mjs": "90cf61b558d6a8a53873e436725c00bf32eb22a35f78c23fbcdd2c446f8b4041",
  "scripts/fake-magneto-api-v191.mjs": "abbf2bb50223e0c8bccd0510777d59d6cddbcd5cd005a717ce9b2121e374d85b",
  "scripts/fake-magneto-api-v197.mjs": "7cca0d5c2105191c7739325992be0750d0f344ec57e1b965c74d26d6cd0f8b8e",
  "scripts/fixtures/bar-sr-golden.json": "7da256f3ea4fd2456038d1bfc326f5f2537fece2bef54105a01f0ef66c8856c5",
  "scripts/fixtures/continuity-bodies/ok.json": "d824d38c4ad6720a9a18502d4f03d6e0f7424e553bab667d1e9cedfdc47a3ca7",
  "scripts/fixtures/continuity-bodies/schema2.json": "2aec04960eae256890eab7304ba6c491588faa30962010260368a48190d2c792",
  "scripts/fixtures/continuity-bodies/stale_tail.json": "261db1f7bbfa15bc66214fb2c529ae16a9d992d181ed24dc85c8fae1902f09d0",
  "scripts/fixtures/continuity-bodies/sum_drift.json": "e9f09ee0e6bf961c693c7ba508a87a32fef5b7983e73285468a3be08f11e2002",
  "scripts/fixtures/continuity-bodies/truncated.json": "524c5271100d0e90f0f3fafea06ed526974d8986f5a701f1464146e6ce388625",
  "scripts/fixtures/continuity-sessions-bodies/missing.json": "b8cb9cf4a49769166161223a1fd7b83c4cb9831912ab631f3b7a3cec1feb46de",
  "scripts/fixtures/continuity-sessions-bodies/nullmix.json": "a64167cacc1c898dff3eafc85a82b632fb1dfc7230c387098d80d94dc7b4165d",
  "scripts/fixtures/continuity-sessions-bodies/ok.json": "d28f2a92dbd8be9e47a3540f629fcd9c70520a54166e901e5c2a5ce50dab60a6",
  "scripts/fixtures/continuity-sessions-bodies/one.json": "23c601961d1d994429f95b964808336e1cd8b3f79ec056084250a68f703d7289",
  "scripts/fixtures/continuity-sessions-bodies/order.json": "f3d4aca0473e42ff798ffdbf6a4afcfc20ecab8f4382c5325730f941ea1f2a87",
  "scripts/fixtures/continuity-sessions-bodies/stale.json": "0a7e56fe1a2a7d01f16164e28b27375637a3f8d4392995cfdf1792ee1cce577b",
  "scripts/fixtures/continuity-sessions-bodies/zero.json": "9695f2e371d631d3e70c59bbbb13c11cbea7447876b583d20c0ee23b80b367e8",
  "scripts/fixtures/daily-cost-bodies/PROVENANCE.tsv": "3ecec0fb0baa5b6ab42e84db02e753f5cf68659907593ac944737715a71919f1",
  "scripts/fixtures/daily-cost-bodies/days-1-today-pending.json": "c2d4e9d812878e0699323b13b10b8c76bbc1abf932e702ed1f6896dc7f762106",
  "scripts/fixtures/daily-cost-bodies/dst-fall-25h.json": "3d3260b8258aa8f2cea9cf4388775c61d16e3fc62ab0b5e24c0512216b42b449",
  "scripts/fixtures/daily-cost-bodies/dst-spring-23h.json": "446467468adc88c6ceed531e4113dcb8cef696a2211d2608a71822e409a23c1b",
  "scripts/fixtures/daily-cost-bodies/ok-31d.json": "b36c6849eca1fecb9c7da60fde80f13f46ecb0f2e101791f8183bf57c70842e3",
  "scripts/fixtures/daily-cost-bodies/ok-7d.json": "b5ea86f851e96612060a83f5f79de84ecb0778ab92e4a5f04df4b261032490a4",
  "scripts/fixtures/daily-cost-bodies/partial-late.json": "91253ad09e27df816ac558239e23fbef67461618ae1a6506e64d1e8217826d1b",
  "scripts/fixtures/daily-cost-bodies/unknown-decreased.json": "5a0c0ea38e0a1596fd8bd22e0029595bbbe7c724544d185dd5d3230ff99151fc",
  "scripts/fixtures/daily-cost-bodies/unknown-missing.json": "78cc23524dcce0f435d4818935ddecf9be01119d61cd3669efdaa07ca2b3e8d4",
  "scripts/fixtures/daily-cost-bodies/young-399d.json": "f47f10d207650208b962b3658e409096de4eed0367dce4341bff1c4ba22b5210",
  "scripts/fixtures/daily-cost-bodies/zero-kwh.json": "f28d3701a66e2e4efc3dd4d4c8fbfed10d0130166f3698c10111b50b121dce4e",
  "scripts/fixtures/dht-continuity-bodies/PROVENANCE.tsv": "827ab5e63fdb4c4ebce0e801882a998cfa3c1929584a8cea8425b4e7b44315b1",
  "scripts/fixtures/dht-continuity-bodies/broker_down_tail_api_gap.json": "27776a3ffa7e4cd5eb4069eaa889f66f6ed5868147072b906a6038a0a0c14589",
  "scripts/fixtures/dht-continuity-bodies/cold_start_503.json": "365092a02590c3260e750df78cb737fae9fc9ab71f67c0cbec3feff4b25c7ad7",
  "scripts/fixtures/dht-continuity-bodies/continuous_no_gaps.json": "853c16c7d0a6b21bbe4e1cc30c17fc8c3d69fc9120a21ba37c537e5c2421b875",
  "scripts/fixtures/dht-continuity-bodies/field_divergence_humidity_gap.json": "8bdeed53f57e50fd4d44721e54eb902661df2ba6c26c42a16ece0f33b89de3de",
  "scripts/fixtures/dht-continuity-bodies/limit_truncated.json": "57f821cb590bbee9cf1b8db7eb53dcb7be3d7da6d27f638a588fee12fb8e8599",
  "scripts/fixtures/dht-continuity-bodies/mixed_kinds_newest_first.json": "cd3dc84ba1ea394943eab80fd97a4e7f9a2351f8f1bca5db62c80fc4e2a5ee74",
  "scripts/fixtures/dht-continuity-bodies/silent_tail_sensor_gap.json": "b3db8b11dce250f56c96504d74bf078b66686b2df688e75b2257991b54b525d7",
  "scripts/fixtures/dht-continuity-bodies/unauthenticated_401.json": "a10d58061396f366e40ef4525d28c11882b6fbaea2495b272fe1d47195dd75ef",
  "scripts/fixtures/dht-continuity-bodies/window_without_samples_200.json": "e36b77f76e8b5811473d08b52c59ae1fadfb184c7a36f0c19fc81159c8783ca9",
  "scripts/fixtures/dht-history-bodies/PROVENANCE.tsv": "78ca1c1fb20d0b521b4168d536483fd3050a6b8f083c01a572f36c0e4c7c3ad9",
  "scripts/fixtures/dht-history-bodies/building.json": "efbee0597f84c945896e52cc7b198bbab65478ac3e8c9905d32ef669415459b0",
  "scripts/fixtures/dht-history-bodies/dst-spring.json": "c89d2d0b1c60cae1fe3389bb241d5d95c7277470acd89b037dfb9c6d1b2e1680",
  "scripts/fixtures/dht-history-bodies/empty-ring-503.json": "3f94276ce70bd9d8b88f0c4baa101fd3548387a336a9e31bb2b328e8a47858f8",
  "scripts/fixtures/dht-history-bodies/expired-ring-503.json": "3f94276ce70bd9d8b88f0c4baa101fd3548387a336a9e31bb2b328e8a47858f8",
  "scripts/fixtures/dht-history-bodies/future-only-503.json": "3f94276ce70bd9d8b88f0c4baa101fd3548387a336a9e31bb2b328e8a47858f8",
  "scripts/fixtures/dht-history-bodies/link-down.json": "a3978f90314f4931c104b21533eefa9b0be685de57dd495c956d417b7f165997",
  "scripts/fixtures/dht-history-bodies/narrow-60s-empty-200.json": "f0a620dbbdcce467833bb40b5e12e16d1570ddb94bd681d93c4cd83f141dd4aa",
  "scripts/fixtures/dht-history-bodies/no-humidity.json": "e25996245f6aaf79a334f41f9d1fb4377cfa0d6a98ed3ae76941be636238eada",
  "scripts/fixtures/dht-history-bodies/ok-15m.json": "8d2395d20e05bf5a5955d0816836e656cae9510fe2b06edbfea277038d43e953",
  "scripts/fixtures/dht-history-bodies/ok-1h.json": "dbe998292ccb770439e1ca1e44dc8893dc8451841ae14c0cb07d8412e7a9ee25",
  "scripts/fixtures/dht-history-bodies/ok-24h.json": "66ed5a0a02a716dd188b973ba6a398c84c34f92ed04542b9572d276a6c8d61ad",
  "scripts/fixtures/dht-history-bodies/ok-6h.json": "06135db38265cdcfb3d0e040e4f9921f91a53eb0298f05b6709ea556b4334629",
  "scripts/fixtures/dht-history-bodies/single-sample.json": "98bbc675f8e8a67719c5921ad08024f03e2647eaf2280c9032f48c2f9487eb92",
  "scripts/fixtures/dht-history-bodies/truncated.json": "9f376233d8d6549b98d40f662a9ea6036d72c9f04133626161f85455b032f313",
  "scripts/fixtures/dht-history-bodies/wall-step-back.json": "9d0f3c01e4def044001b52375279e2766ad5a5eb2fb1dd291ba5f635fc43c565",
  "scripts/fixtures/dht-stats-bodies/age-30.json": "968e3dc6922242c7685bb71d372aede7490e04750a0d3bafaec7679299bee3a7",
  "scripts/fixtures/dht-stats-bodies/age-31.json": "260db0cf1471cb630ecb5c44969391ebba17ef4ed73709b166d4f71a45ae0d14",
  "scripts/fixtures/dht-stats-bodies/building.json": "92974bc0fbfa0ae14c787a16673379a59a854a72dbe51f1c9f4ec89857e94cfa",
  "scripts/fixtures/dht-stats-bodies/cold.json": "08e872ce0637ceea2b54b45a211a7086b91c4b713719ee57fba4ab574f0bad21",
  "scripts/fixtures/dht-stats-bodies/complete.json": "4054d82b9f2206deb29268b3f01a133842cfe39cbbd21a669416e15b46893c96",
  "scripts/fixtures/dht-stats-bodies/empty-1h.json": "e8bed1356d8c22ddb7c017335baa287c6f3dba542b0ef45f0f3fac79f84b8986",
  "scripts/fixtures/dht-stats-bodies/hot.json": "f5af9488cd3f2f164501c30358704879b6d33573651307d8721bd10bba740203",
  "scripts/fixtures/dht-stats-bodies/linkdown.json": "50a39332f3d836376b1c9eac02a3cf8d51a555349634424ecb2c23810cc77ab7",
  "scripts/fixtures/dht-stats-bodies/no-humidity.json": "4013bff765b54e89796435fd39e6494b75795d3b7279186068d4852206b4e365",
  "scripts/fixtures/dht-stats-bodies/old.json": "93f5fc557a9676053c340b7cd6c5f0d93ed12531f5ad239e4b88a25316988032",
  "scripts/fixtures/dht-stats-bodies/truncated.json": "cfe73f312ba5d1a5445edcab40c031ed7c83212e86b0256ecdad2ecf83f08cc6",
  "scripts/fixtures/dst-frames.json": "d11d9366da154682816f147a1963de3ebd54db320ec2125c9984aaa34c260dbb",
  "scripts/fixtures/energy-cost-bodies/happy-31.json": "58526cf93f90a0e80e62dd35de0fb41ca2433ce52b2f823b7fc9b12204eadf6e",
  "scripts/fixtures/energy-cost-bodies/happy-7.json": "8e7f9310c284a665f571e843e4a2c079f8445f8dd768de3ff3a00da102da0f59",
  "scripts/fixtures/energy-cost-bodies/missing.json": "cc4a734d549b65ddf07c20396a627329eb440fe07bb4e69ef61c337dfeead08a",
  "scripts/fixtures/energy-cost-bodies/mixed.json": "5addcb9604479f6125781c91aa992a0f11414185fb2d6685c7bdfb533bed844f",
  "scripts/fixtures/energy-cost-bodies/partial.json": "4d6cda9bcb12fea4b278230c4e69b194cf5f389991e848faa53a86febac47859",
  "scripts/fixtures/energy-daily-bodies/PROVENANCE.tsv": "45fecdca7b2da698d5dcb9e9f9dcf19960c2dcffd7ae542d2c00c10c3d4039b2",
  "scripts/fixtures/energy-daily-bodies/days-1-today-pending.json": "6363fd923ec06c4aedaf589faeca490c5e6d0a1855296066e344c8764c6d0c1a",
  "scripts/fixtures/energy-daily-bodies/dst-fall-25h.json": "def887120caa1b99c09c5f7ebf3cbda590a3861bfe1ef2a6ef6ba195d3d9a90f",
  "scripts/fixtures/energy-daily-bodies/dst-spring-23h.json": "ae252a6ddce1f38fd3bca691eb9b61ff74307eb11fe651c0fd5aa7959808aa48",
  "scripts/fixtures/energy-daily-bodies/ok-31d.json": "efa323ee2821c278fe69060f63ab433ab2c6167abd1c1012940f6981e6e4d1b3",
  "scripts/fixtures/energy-daily-bodies/ok-7d.json": "c7bfd4be9eda2f84edb48ed1692b44911b94ce79734c71ddc9a9b6ae0dbdc218",
  "scripts/fixtures/energy-daily-bodies/partial-late.json": "641c66eadfd023e73fc621c3cd68d8357aa028ca1e49a53e4bda7c1fdd5e6632",
  "scripts/fixtures/energy-daily-bodies/unknown-decreased.json": "f5bd87139bfe9689106f290c1c767f3ef6999f9f42ac20e40e03d8d66a56ce90",
  "scripts/fixtures/energy-daily-bodies/unknown-missing.json": "36a79703685c5303fb73cddc7ea06e5623050e99411058ffdd63ddce21c08841",
  "scripts/fixtures/energy-daily-bodies/yesterday-pending.json": "f9440f6f4a9c82f25b4b8c01f4b49c0bdcc5e6549bacdeb792058f148e5b3660",
  "scripts/fixtures/energy-daily-bodies/young-399d.json": "ec41ecd339294be09e7dd00bf54630d29cdd6d7c2de14916aaa5d5395d9a6ced",
  "scripts/fixtures/energy-daily-bodies/zero-kwh.json": "b2099c7ff1574985365cd52da1f6d0355636c1bd316932062d4add23cebcb277",
  "scripts/fixtures/energy-dom.json": "c430c29e3367f9f2f65d0fe4696d4e70ba2f46f6bd88a02c1c1b97639d1176df",
  "scripts/fixtures/energy-months-bodies/PROVENANCE.tsv": "97aa6f481f6bfe8d6e287049c3b75133aaa29e00ffdb0305f2c655bdaeaa892c",
  "scripts/fixtures/energy-months-bodies/SHA256SUMS": "1fd1784b6744f09ee35cf3f24c57e7543d046850f5f9b8aa33f4892f9a391681",
  "scripts/fixtures/energy-months-bodies/cur-missing.json": "2969ba0751d14186868da284e7f4cd9c2df74b9d91ca9039d2ac79661d19d244",
  "scripts/fixtures/energy-months-bodies/decreased.json": "ec8ae68822f76d2753a7850485c4ef4789d1a1fd50438f684334df663e8004dc",
  "scripts/fixtures/energy-months-bodies/dst.json": "14c1afb53fd49805a56fe311790c6efc6529b7d2f5c5e6a8b64fd6bc07e5cdda",
  "scripts/fixtures/energy-months-bodies/first-after-snap.json": "75d58e47c1eac921dca475ade49d006054a927f97a41cba730a969705bb57627",
  "scripts/fixtures/energy-months-bodies/len13.json": "17f7346ec2e9a66d910f8edb6b73f3e48dca6eede44e03ae4fc5eda4324aff9e",
  "scripts/fixtures/energy-months-bodies/missing.json": "96185a11ffb1a9cf6e5c0a336b3956f1e54793cc8ca6218aef91daa9c2811027",
  "scripts/fixtures/energy-months-bodies/ok.json": "14c1afb53fd49805a56fe311790c6efc6529b7d2f5c5e6a8b64fd6bc07e5cdda",
  "scripts/fixtures/energy-months-bodies/partial.json": "306435aebfbaf1a3ffa81b134fd5f381a35efb27ef88e3525d11883af0b5c78e",
  "scripts/fixtures/energy-months-bodies/pending.json": "df8db1651863b47e4382e3314616ea5c7813ff86210e5df2a43a129de5a5159d",
  "scripts/fixtures/energy-months-bodies/today-missing.json": "5b1a388a7103d247d8992b56f3975873e12386016c8e508578d418d6913c5b57",
  "scripts/fixtures/energy-months-bodies/whole-kwh.json": "83ba9999769fbd1c067c1bd0e40fe4e53cd826697abf49a43611fbe7592fd9ab",
  "scripts/fixtures/energy-months-bodies/young.json": "1deefb33db1b6b8ca6f12ebd7ae4bbdb1fb1094df42f155a15564771490861c5",
  "scripts/fixtures/energy-singles.json": "7d3e357e9c1bc9db0c6a5f1e294d2a48ccb39d69560fd99c37ed32385ee64dd3",
  "scripts/fixtures/energy-weeks-bodies/PROVENANCE.tsv": "1c876b7e87065751d0effa4e39e7763c802ae8fcef31c65a0f1f2cbc43c01348",
  "scripts/fixtures/energy-weeks-bodies/SHA256SUMS": "61eeb2a0286a6b6472de270b2f90d48c4f7763f3ebe855e4d6218af3a6c86bb2",
  "scripts/fixtures/energy-weeks-bodies/decreased.json": "399f0cc07dbc8ed8afb4f5e8d9362bdb26564f6cae3d2a039325a98d3b0b1d83",
  "scripts/fixtures/energy-weeks-bodies/dst-mar.json": "687f4b0a71af7b2320325253e37ed75fc8e44b3574cd658d33a87fab4dd85d78",
  "scripts/fixtures/energy-weeks-bodies/dst-oct.json": "375e569f8b004b614282f2bce262952115e59e3c68f2d7397daa5314786b5c8f",
  "scripts/fixtures/energy-weeks-bodies/full-57.json": "e710cc7fe3746bf7ec2bb765ec57bf7770cad0a555938b77fd1da2886dbee725",
  "scripts/fixtures/energy-weeks-bodies/http-statuses.json": "d1627de7b46a248c69863282692dc6a37f2ed8ac28d70e3e155cf97c5abddc23",
  "scripts/fixtures/energy-weeks-bodies/ok-13.json": "c93f286f9c217f16f3b169ccfec6e089f016d2dd8ead51bdc6327c76fac528f8",
  "scripts/fixtures/energy-weeks-bodies/ok-8.json": "b4f03e307c8345f5bad91030af74c5d2a8d1757ee6cb52670f246f00dccaef0c",
  "scripts/fixtures/energy-weeks-bodies/partial-late-monday.json": "867fb16fafac343aff7a16619c4b49e968e13502968b8d1184057bffa9b8a306",
  "scripts/fixtures/energy-weeks-bodies/pending-monday.json": "ba82ee320cd4277c4fa10b3e2bd07a76cab72b8ff3e42838bfeee6130d4851f3",
  "scripts/fixtures/energy-weeks-bodies/stale.json": "e99c1023b12ad12d7ce3ba3ffadd0602135af51e5b4881d30d59a11e41f5afe2",
  "scripts/fixtures/energy-weeks-bodies/vacuous-all-unknown.json": "469a3f9579d89f6b484717b0d86b2db1b7f5b6a3eed2e058aa0eb8b59407236c",
  "scripts/fixtures/energy-weeks-bodies/w53-year-edge.json": "d2a6ac3de979d1c038faf7c015372305a54f1271ae79e61aaa6a6ff8f436bda4",
  "scripts/fixtures/energy-weeks-bodies/weeks-1.json": "9203fe58999cbc4a6c724c0109644e42370f31c1396d271539b77c73481b2bf6",
  "scripts/fixtures/energy-weeks-bodies/young-26.json": "1b836477c45f301c1562ed4c45095fc37db3fe1146c7d9cf360093ea6e3d7109",
  "scripts/fixtures/energy-weeks-bodies/young-57-first-1006.json": "eb0b5fced5f01db659d8b869ca3f4d518baead845a5f48ae1e0a81db103ec5b8",
  "scripts/fixtures/energy-weeks-bodies/young-57-first-1012.json": "0d1148588d809d8316c57cef77871e095ddf1944dd9fc63ee4fef911e4dcd6b6",
  "scripts/fixtures/energy-weeks-bodies/zero-kwh.json": "102155bf438754a710a355204e107570a27e37a124e80e5cc955a8d0c7ff6992",
  "scripts/fixtures/energy-window-bodies/PROVENANCE.tsv": "7b1730b14a63e05357e74f57a81df6fa36f04cb14012a55ff87807630777dfa9",
  "scripts/fixtures/energy-window-bodies/ok-last-month.json": "45609f161d3f49376e16c89bf250f1508a2b2a5ae2508d403d9d536adcc65d26",
  "scripts/fixtures/energy-window-bodies/ok-tenths.json": "8a2f9d4373e8ea7e674fc29853a93fc203c51f5845ca11bf4b44de88847d65ae",
  "scripts/fixtures/energy-window-bodies/ok-zero.json": "b7489a2c2f349f67a8e7edd35e4c4dacb8de33b528fe61f8dc5b9ac2c963412e",
  "scripts/fixtures/energy-window-bodies/parse-window-matrix.json": "70521d76486472bd89d854294401c6f81349edf8ee35b552e760d1dd9f9ee9e7",
  "scripts/fixtures/energy-window-bodies/partial-late-both.json": "e551283f6bce0d82ac09890dca6dd774cbd8badd5273a76c2ed91418268115bb",
  "scripts/fixtures/energy-window-bodies/partial-late-end.json": "42183111428b511b7e2332cf6fa5feccde4bbccdd981a745eb4a438f2471dd03",
  "scripts/fixtures/energy-window-bodies/partial-late-start.json": "6c81d4cae18b7930930dc27ae72af07ed7ddb6cad468a3cd0e98396c8bffea8c",
  "scripts/fixtures/energy-window-bodies/pending-end-yesterday-no-today.json": "3803c9c2335037be1fdd6e61ed052e1c203c3a0fc29046462bfee6ffbe9a831a",
  "scripts/fixtures/energy-window-bodies/pending-future.json": "8c53744e0f3e6173635ed8487deefacb7add5868661fb752874bf42f91cf7329",
  "scripts/fixtures/energy-window-bodies/pending-this-month-open.json": "94295172b6557227e5ddb75e5e7c6504577372712fb731103e4c32b41deba1b1",
  "scripts/fixtures/energy-window-bodies/unknown-decreased.json": "cd2c599fd89e5ad7341becb289832a4778f061cc301f96cfb379b0c226f1a49b",
  "scripts/fixtures/energy-window-bodies/unknown-missing-start.json": "382b336a1221aa94959f14e9f5f07017dac7f7150e6a5465f845c049a17b7e41",
  "scripts/fixtures/energy-window-golden.json": "b6576a155d821b9d2f722205b70fd7b0afadd3b5a40dfe0e00a6be38409b7303",
  "scripts/fixtures/hours-cost-bodies/PROVENANCE.tsv": "eeebfa451c90f0584b5827fc1669e1baca680f6a3a1741aad293b896758a7c65",
  "scripts/fixtures/hours-cost-bodies/cold_start_503.json": "8da953f5337ff4de6ef235cea966e76615a3455dbf9bd113932cb1573d29966a",
  "scripts/fixtures/hours-cost-bodies/dst_fall_back_25h_yesterday.json": "96447e2acd7877a488296cfdef75d5814e993e166486ef95fa8418c5e383d4da",
  "scripts/fixtures/hours-cost-bodies/measured_zero_hour_priced_zero.json": "15cc47c2a161b98e29908d57ab8b1bf3eacfdd9895eab45c841a5901327ae737",
  "scripts/fixtures/hours-cost-bodies/no_energy_hours_503.json": "2c6750a942ddc63d775973ec8cdff42d1f12d62d6e7cbbced7b30428a76c9138",
  "scripts/fixtures/hours-cost-bodies/past_empty_partial_null_totals.json": "3b98587ec73e96f3460a2dcf332d5b380e0a1e978f7d74db815a7d5d18383875",
  "scripts/fixtures/hours-cost-bodies/row_sum_differs_from_day_price.json": "8dcb8820e6006ec5ee9131ec3d1715226ddb9252061c7b6ddf49313841056f11",
  "scripts/fixtures/hours-cost-bodies/stale_retained_504.json": "694976308c7c3da92597bd075de8c88998e33639fa7631e4889f371544de93e6",
  "scripts/fixtures/hours-cost-bodies/unauthenticated_401.json": "a10d58061396f366e40ef4525d28c11882b6fbaea2495b272fe1d47195dd75ef",
  "scripts/fixtures/hours-cost-bodies/yesterday_and_today_priced.json": "18189da2b6d7258d67ed6888213a94c5cbb8986e9e4f5ca8399adf7464e48ab0",
  "scripts/fixtures/inputs-batch-golden.json": "d4056cf642d764fcd241f930355e79d5844d2a05f09cc71fdc8bf359a96ae5d3",
  "scripts/fixtures/inputs-batch-lines.json": "1ad8e272596512ee7f9c01c1eec696c052915a4be798a080d53ea5751bc1f4da",
  "scripts/fixtures/integrity-card-bodies/boundary.json": "5a052599b53e4b847ca5c1843b2979cedd5fe356a5cb4eda1cd0369474c15762",
  "scripts/fixtures/integrity-card-bodies/events.json": "16993aa1f8ce77946d217fcbe4fd066d8c9b46c2b15809671762536649f55174",
  "scripts/fixtures/integrity-card-bodies/fresh.json": "be6631116255b6db060862685f984ef12318e23a3a0fb7f312bf31c76ba0b604",
  "scripts/fixtures/integrity-card-bodies/ok.json": "a5729b45c1cfdaa9f682321f36caaeeb04438e7b27a7ddd96308be56c5555b5c",
  "scripts/fixtures/integrity-card-bodies/partial.json": "3ccd4c9bb157c28fa41921fa56f86c5b1f6f8a4ba0dd8e565d9c95d0499a6d02",
  "scripts/fixtures/leaf-dht-golden.json": "9b6f8e6d82042f636a5df3743331c9e80ae746f1e7ac286b0a4251ab849cf0f0",
  "scripts/fixtures/leaves-age-bodies/apocalypse-heard.json": "d45451b0506da1ac86d81061f9bd812b28da6d22fe8cf960b564da9db186505a",
  "scripts/fixtures/leaves-age-bodies/linkdown.json": "1e5987b05f01ff1e6a95d09fc14e83f81d9b79708b2457a581d60db122aba5a1",
  "scripts/fixtures/leaves-age-bodies/normal.json": "dc0d41a62027d0c7d29071c4a423d9dfa853b7e524136f8c1e48ce60ad53bb95",
  "scripts/fixtures/leaves-age-bodies/quiet-day.json": "b9a91524e4af4544f60e14a5e83b2b56226295430491004d162afb282cce1a00",
  "scripts/fixtures/leaves-age-bodies/restart.json": "186e7b9d748fac057ab5745faf85218653719c3b876ad6a8a83efc6808114d88",
  "scripts/fixtures/led-mode-bodies/PROVENANCE.tsv": "1cb4c3afcba796dfa1edb897692e4299ddc1cd864eef80eed7cf3b0a1d9c0c99",
  "scripts/fixtures/led-mode-bodies/after_invalid_payload.json": "23608ee75512d1e4119aa235a33b57e5a6f63623e8c3c66aba79c793ff9cec4c",
  "scripts/fixtures/led-mode-bodies/asteroid_christmas_outdoor_solid.json": "deb60403505594de0ed886c8b6109155bf143d2123dc68d2459db74830a609ed",
  "scripts/fixtures/led-mode-bodies/both_christmas_live.json": "38b576ec78aea2604b8690dca74731cfb3685c2fab0e5cf39a9199d382d4fc62",
  "scripts/fixtures/led-mode-bodies/both_solid_retained.json": "e3f9359e2e60ce245ab218b3a2ae7eb704dd64a99c40f7100a76520f44d6699f",
  "scripts/fixtures/led-mode-bodies/cold_start.json": "a14dcd4fe6e549a57f1b4459d3e03bd8b155700d6740ae609904f7cde88ad1ec",
  "scripts/fixtures/led-mode-bodies/link_down_past_grace.json": "222578893a7385296a8b055b3ec473aa18b571c6f52158639b66d1343bbdda2a",
  "scripts/fixtures/led-mode-bodies/partial_outdoor_missing.json": "7978e764eecbb6da91055d517f134d1242c56c189a8fd291da5726c3b4c47e1d",
  "scripts/fixtures/led-mode-bodies/status_offline_stale.json": "9a80188b95d41ff5789a8ca7e38513bc7baf7e0645441ba6661c005a505f354e",
  "scripts/fixtures/led-mode-bodies/unauthenticated_401.json": "a10d58061396f366e40ef4525d28c11882b6fbaea2495b272fe1d47195dd75ef",
  "scripts/fixtures/link-health-bodies/boot-never-seen-down.json": "d287412a7e3ee536868c7854a0d6a4d8b9c442f2aa8ac4ba61f82600d975cb53",
  "scripts/fixtures/link-health-bodies/gap-lower-bound.json": "f5692c21debf260936dbd2eae7c5695da44d459c622445985b379f5948fda54c",
  "scripts/fixtures/link-health-bodies/offline.json": "7d86ba2cf75ad3bd808caeaf9411ca534319ee7cbc816843a36f106d61e7da0c",
  "scripts/fixtures/link-health-bodies/online-baseline.json": "9d21d360577cfe5af1cdcc4747832ea514001407631d7cd8b5125d2c21c2b79d",
  "scripts/fixtures/link-health-bodies/online-building.json": "0b2dd27c21035e3a38366b46fd51e2b018d25c5084db590743addea4285d335f",
  "scripts/fixtures/link-health-bodies/online-complete.json": "c355c1241b17f5a1e22af00c55d0eb30000f44a7015ada0f0c79dafadd105451",
  "scripts/fixtures/link-health-bodies/online-grace-down.json": "7e37584ce9fbdccfbccdc726625ad16a7bf6063140253a71077fe757cfb3db62",
  "scripts/fixtures/link-health-bodies/stale-link-down.json": "1cb95fcb5dd083e3c7d8119e61fb8aee32a4bcbb60e39f7140f8fb783238fcd5",
  "scripts/fixtures/link-health-bodies/stale-not-seen.json": "7b15c11b5e235a8e88ede8f92d0f94d978779668fec8edb4214c488ff07dac30",
  "scripts/fixtures/link-health-bodies/truncated-building.json": "bdf4f0cddfdb452f9b5702b4907d7f28c173fc2fa0af5dbae43b42c915ce06d8",
  "scripts/fixtures/link-health-bodies/truncated.json": "bacc555098c847369f05fa96093e6905cbbd899b965378b019c1c182c2d92a7b",
  "scripts/fixtures/link-health-bodies/unknown-never-seen.json": "b7e9865e2df556f13f9217548ed0bbf56c8f0cb174a4fb0972856db5af28f29f",
  "scripts/fixtures/link-health-golden.json": "ca0db922a016c4e245e6c1e122ab38c63c16a1fb50094378b0689943c05adb3b",
  "scripts/fixtures/link-health-transitions-bodies/PROVENANCE.tsv": "a46a733eedecad65039649c8d63977abcd778047e804a561eb875145363390fa",
  "scripts/fixtures/link-health-transitions-bodies/api_gap_and_reconnect.json": "459bebb972ae2d922a6f9348f915cf1729433eca8cda888da268a9c07b4da4e3",
  "scripts/fixtures/link-health-transitions-bodies/baseline_online_only.json": "52ca40268683ccdf3c9d6e15365c79c49a72d3dc527a49e9791a40a117ef2f50",
  "scripts/fixtures/link-health-transitions-bodies/cold_start.json": "ca5c4d21804b03444278316a77018627839dac2baae31634bdd479abb3b9a4ad",
  "scripts/fixtures/link-health-transitions-bodies/limit_truncated.json": "e25b351cf87edd026b6c5bfebe84c4182920e823ae753a3d6b29c471aa6d2d5a",
  "scripts/fixtures/link-health-transitions-bodies/link_down_past_grace.json": "985ba55b36867a857ee059d93038a583b507f04eb41b8db5d1d32f38f68362a1",
  "scripts/fixtures/link-health-transitions-bodies/live_flips_online_offline.json": "7b554b60040ccfcda711c6d782b3e4f9a226c97defc59ac7cbaea542880e15ec",
  "scripts/fixtures/link-health-transitions-bodies/narrow_window_empty.json": "1cbdae04ffa3deef31742fbb08aff87346863e64a3e54f0326c412ab97692f51",
  "scripts/fixtures/link-health-transitions-bodies/ring_cap_truncated.json": "4ee1b1bfce329da008c75011bf06224719502b6843159582ebd96c455293949e",
  "scripts/fixtures/link-health-transitions-bodies/unauthenticated_401.json": "a10d58061396f366e40ef4525d28c11882b6fbaea2495b272fe1d47195dd75ef",
  "scripts/fixtures/loadshed-dryrun-active-bodies/01_idle_dryrun_boot.json": "5ccd8a2523df007118c08f9647c6bdc7b6d4606d9367563d32f62a676112e806",
  "scripts/fixtures/loadshed-dryrun-active-bodies/02_mode_off_empty.json": "8e787658653407102437ec5ec95ef6145ff7c859b8003f8aa8156cc33a778f69",
  "scripts/fixtures/loadshed-dryrun-active-bodies/03_single_active_raised.json": "0fc2fa4e34bf3bf4a6dd9312b825ecce3cfe87de5de77ba879068597519bad8d",
  "scripts/fixtures/loadshed-dryrun-active-bodies/04_multiple_active_raised.json": "72a6ae84e144d8f7db4aa59c37d340bc2ac62775a08384395a9c39714fe9a618",
  "scripts/fixtures/loadshed-dryrun-active-bodies/05_priority_min_on_skip.json": "07d8fe183b4081deeba5ea1c786aa75d40c9ac423d5bb6b5bdd2531f7e3210f5",
  "scripts/fixtures/loadshed-dryrun-active-bodies/06_restore_cooldown_blocked.json": "46a0e3d8d46051015b1d7f49fc8724779f38870168dfcd12ef2e314a92b19d66",
  "scripts/fixtures/loadshed-dryrun-active-bodies/07_min_off_blocked.json": "5cde29d52653d861818df8360bb4e20cae5155e76ef6a737d17330b7fd931bcc",
  "scripts/fixtures/loadshed-dryrun-active-bodies/08_gate_held_frozen_non_mutating.json": "c113579a3e9c98c5ea4744d4f34123a1e6d37ba6d63a78b0c81b9481b3b19bf6",
  "scripts/fixtures/loadshed-dryrun-active-bodies/09_unauthorized_missing_header.json": "a10d58061396f366e40ef4525d28c11882b6fbaea2495b272fe1d47195dd75ef",
  "scripts/fixtures/loadshed-dryrun-active-bodies/10_unauthorized_invalid_token.json": "947442391553f0f9e3112e6cf5ffe068350ca91d21705b4dd9b4c9b2d984061f",
  "scripts/fixtures/loadshed-dryrun-active-bodies/PROVENANCE.tsv": "4a738478d97de899d871dd0419c41161a16afe85fc34a2a60b77fedbd1f3433b",
  "scripts/fixtures/loadshed-dryrun-table-bodies/PROVENANCE.tsv": "44efa7fde68a0007792b44509372ba6a7448ae4041481ce0a30c43393b6c860b",
  "scripts/fixtures/loadshed-dryrun-table-bodies/bad_mode_off_empty_200.json": "0b1cadf49ea46fcbf2d39a3f14c76c001f0193b9f9c5fc8be176fec0dafa3acf",
  "scripts/fixtures/loadshed-dryrun-table-bodies/dryrun_bad_table_200.json": "af37bd6ac5da8ca0629037c2c21e6ff9dc52c6ac0ad0f3bc7679fb423c313465",
  "scripts/fixtures/loadshed-dryrun-table-bodies/dryrun_default_table_200.json": "ac39244bbee216330914ada72a2ab166dc8f58bc26b76de3bf67a475b0dbefa6",
  "scripts/fixtures/loadshed-dryrun-table-bodies/dryrun_missing_table_held_no_table_200.json": "05df5918706175b3e6f7dbace51bd527dd8bcf8e93569bd2b415c69f64700e0c",
  "scripts/fixtures/loadshed-dryrun-table-bodies/dryrun_unsorted_never_shed_dropped_200.json": "ceb1b420513dd63deece324badc052ae6ef06ed8ece2bf821abd99cb3c7cfca5",
  "scripts/fixtures/loadshed-dryrun-table-bodies/held_mode_manual_200.json": "5bf2772c0610c06e170bf14c18950df50785a587530675959167c5c113c6dda8",
  "scripts/fixtures/loadshed-dryrun-table-bodies/invalid_token_401.json": "947442391553f0f9e3112e6cf5ffe068350ca91d21705b4dd9b4c9b2d984061f",
  "scripts/fixtures/loadshed-dryrun-table-bodies/labels_unicode_defaults_200.json": "a9fdd6e64d7486ce7bf352c47c6d9a8314bc0b757300702a932164e99d578d49",
  "scripts/fixtures/loadshed-dryrun-table-bodies/mode_off_empty_200.json": "89336c578ce1187923c90bddd4908f40d6f093ba20f730171fa0c9b5903c8cc9",
  "scripts/fixtures/loadshed-dryrun-table-bodies/unauthenticated_401.json": "a10d58061396f366e40ef4525d28c11882b6fbaea2495b272fe1d47195dd75ef",
  "scripts/fixtures/midnights-bodies/empty-window.json": "aa5719b13303520f0f2a2e5320a0b8441e8e239d772a714d976269dbf9b7a755",
  "scripts/fixtures/midnights-bodies/fresh.json": "a2e59d376689cd02149a70a126a7536288ef1c4800addfe4ac0c1bee856d1f2d",
  "scripts/fixtures/midnights-bodies/ok.json": "3a7d26d810e2fd18a9d35a649dd0cff5cc8c37a7dec382df3608239dabe42c12",
  "scripts/fixtures/midnights-golden.json": "f35d6c1868b1d6170d50e1ad060b70d9418f1c40039f5fca824869cf1405b578",
  "scripts/fixtures/months-cost-bodies/mid-month.json": "387c14f98f2f9fe5d5833b21d3a2658d98047e4408fce5b7456c352be1ad37ce",
  "scripts/fixtures/months-cost-bodies/mixed.json": "4a6e395b944992070353f42f199c2f4cab96922e1743f2f01cff4f29d1153dcd",
  "scripts/fixtures/months-cost-bodies/ok.json": "e11a1a56a9518790708ccef01f4ce663ffe4f5cfc8fb359eb23dd60951f4b2b1",
  "scripts/fixtures/months-cost-bodies/pending.json": "8861a7d3336abfa06123ace29a1f0e56bdfef643257838705e71b768913a1687",
  "scripts/fixtures/months-cost-bodies/priced-2.json": "bdb96d122b634026a82595dd706843c089f50f7a5cd13965690e1752ea8e99c1",
  "scripts/fixtures/months-cost-bodies/young.json": "090747e1e3ac233d5760763d07ddbc5da11af806c7b9bf003ff08a733e692168",
  "scripts/fixtures/months-cost-golden.json": "715afa8a82b5cd1a93165fdcd816ee60f23a1a6959e63d873be3511c4cd778f4",
  "scripts/fixtures/mystique-dom.json": "60ee6995d02700ae67d993f8a0b60fdbf1f7f84dda287b92eab5579b151ccd3c",
  "scripts/fixtures/mystique-energy-pending-bodies/01_idle_no_baseline.json": "f2e375d3285fc565db766a1178c845ebf60166e3c9ad1ff99b59d76bda630e95",
  "scripts/fixtures/mystique-energy-pending-bodies/02_idle_with_baseline.json": "332128aff643e82a9671d5bd6a0ef291746d99a502ec2a8a340475b1bf61ff02",
  "scripts/fixtures/mystique-energy-pending-bodies/03_pending_up_count1_fresh.json": "8381f1890128d2899fa1f4cbf9117860a6ba19e9c974218f9a3ba8be04829efc",
  "scripts/fixtures/mystique-energy-pending-bodies/04_pending_up_count2_climbed.json": "998feeb91390f32f876951dec52045898c40c40e7dd674f13c01d72184e028ab",
  "scripts/fixtures/mystique-energy-pending-bodies/05_pending_down_reset_count2_span_ready.json": "38f1ff36cf61d7be98b77de41872fb931434ea64b6a7af737f091d6b7a5c892c",
  "scripts/fixtures/mystique-energy-pending-bodies/06_pending_count3_waiting_span.json": "e3111b5a62dd5c01959c9ed16a43fa4c4f562c2ee013eeb3b1d11f0fcf072fa1",
  "scripts/fixtures/mystique-energy-pending-bodies/07_pending_expired_non_mutating.json": "8fee093e6c0d5f314053cecece6066021b108730e10772d767f59a7b07f97f99",
  "scripts/fixtures/mystique-energy-pending-bodies/08_pending_no_accepted_baseline.json": "d9e3ce38b3d12789f66d5eaba340b9f03199ad19a9d13ef0a096370e3aaeaf8f",
  "scripts/fixtures/mystique-energy-pending-bodies/09_unauthorized_missing_header.json": "a10d58061396f366e40ef4525d28c11882b6fbaea2495b272fe1d47195dd75ef",
  "scripts/fixtures/mystique-energy-pending-bodies/10_unauthorized_invalid_token.json": "947442391553f0f9e3112e6cf5ffe068350ca91d21705b4dd9b4c9b2d984061f",
  "scripts/fixtures/mystique-energy-pending-bodies/PROVENANCE.tsv": "0d499de3bf15825d62d1023468478c605776dfcbe5599b722db8209f1290018c",
  "scripts/fixtures/mystique-results.json": "fb5fb2c2a5f050cbf91b107e1d987eda95c1264a346c3bac95b6697e855e5a53",
  "scripts/fixtures/nearlimit-card-golden.json": "88e4cf9b17738144214375b3d6c37f39a6657b36cfa7a4f354c916df79e88b3c",
  "scripts/fixtures/power-continuity-gaps-bodies/PROVENANCE.tsv": "adbbc21038fa0fa80c0970894388622cae2f01cb317ded5569f9838b3d6f52be",
  "scripts/fixtures/power-continuity-gaps-bodies/broker_down_tail_api_gap.json": "432500baf9fa168fb8676a3ab692b2382926483518b38d09ea7779db463b4866",
  "scripts/fixtures/power-continuity-gaps-bodies/cold_start_503.json": "4cba9917f92928fe43aaa842d016cb9b4297c0392e27f9e479d51de5c51503df",
  "scripts/fixtures/power-continuity-gaps-bodies/continuous_no_gaps.json": "c6e63c8edcfc895e4ec29269b1ac6aa400f9a7321ebda1b0adb28b805a9224b1",
  "scripts/fixtures/power-continuity-gaps-bodies/limit_truncated.json": "e2a7418859c6de0723e5a9feac1ed79fd31ac430d15ebcaab8dcb1a45566ed86",
  "scripts/fixtures/power-continuity-gaps-bodies/mixed_kinds_newest_first.json": "a239dcbf55c40a5b39113ac101096df06c64ecd62de85d27d3b9aa0e3e264490",
  "scripts/fixtures/power-continuity-gaps-bodies/narrow_window_no_gaps.json": "2ba00bac3a91b985f794efeffa84cf0d155c0044aa244029805c6077735bd4c6",
  "scripts/fixtures/power-continuity-gaps-bodies/ring_cap_truncated.json": "85e90d6999589fcc1f784dabcd86d4c681e3d12f60da19f24ddc1596b1eb3840",
  "scripts/fixtures/power-continuity-gaps-bodies/silent_tail_gap.json": "37936812f955089cfc8a22cc20aed02f13972284c3d7554791273a1d28a5505d",
  "scripts/fixtures/power-continuity-gaps-bodies/unauthenticated_401.json": "a10d58061396f366e40ef4525d28c11882b6fbaea2495b272fe1d47195dd75ef",
  "scripts/fixtures/power-stats-bodies/down-3600.json": "fc7a4d121bfa27cbe76fcec66dbaa2961b1060503150318e30bc183c9df2452e",
  "scripts/fixtures/power-stats-bodies/extreme-3600.json": "ff084fac99581abee80dad2cb93fe7c89526c9349d8c9d4c691b394c542a7072",
  "scripts/fixtures/power-stats-bodies/ok-3600.json": "8e267ac25bc94026c898ea206a3c6e3f5f27aa1c0ad3ea6d39d92af845ccebca",
  "scripts/fixtures/power-stats-bodies/ok-900.json": "1683891d48cc45494a730bab1c2c73a6f5c0a83db05bf04da3101bdb0fd42233",
  "scripts/fixtures/power-stats-bodies/restored-notlive-3600.json": "e75d284cfce4efd6d6a3dfae03cb87ff7268fcb838d6b6b8ccbf59f4c293481f",
  "scripts/fixtures/power-stats-bodies/schema2-3600.json": "890ab7f7493c22653de70c7329745e1b2841d1d351648388f7bd16bdda42cc1b",
  "scripts/fixtures/power-stats-bodies/single-3600.json": "974b354d5d313af1563938ebca78ef588e3eac9f390d98746865b589dae2b0a0",
  "scripts/fixtures/relays-bodies/body-EDGE.json": "87286518d1586cac20f0dab94915c20cf840e3e837d7aefa617a25227127792b",
  "scripts/fixtures/relays-bodies/body-R1.json": "6cb5499d2dd1c7ca7048b455da0320ae6a7715226102a581131bb50c664e4f4b",
  "scripts/fixtures/relays-bodies/body-R2.json": "89799bea5194736a69a1c329a3e69123f1f8721218b5e2621195dbc4193a0d14",
  "scripts/fixtures/relays-bodies/body-R3.json": "4ec1ec7ccc4dcf20bc8823445cf00ec4414f3939386e7cd60e6721204800d11d",
  "scripts/fixtures/relays-bodies/body-R4.json": "200d3a5e8d72a572dd139e451b377ebfbda794af6ce24599ca5c9b377b5d34db",
  "scripts/fixtures/relays-bodies/body-R5.json": "490c2d1f1c15f35bea54214d6e1c3b05a684d444b581f9ed72109090d69b2142",
  "scripts/fixtures/relays-bodies/body-R8.json": "0c9816f7d6ff103c6c5d5ef116032fdc695039e42c2a1ce32d97b71648409536",
  "scripts/fixtures/relays-box-golden.json": "d6c2533deadfb168ef936ba7b3acd2fce43b7ca0e7759817acf280590e738496",
  "scripts/fixtures/relays-golden.json": "6d5d765de2829691c899793a0b5b0f8e065a4bd66eb3b84ec48b9618b04a3e0b",
  "scripts/fixtures/snapshot-dom.json": "73761d920bb501a5cc19f8edc5303d2801570bf7c0d6668b36ee92944bce496e",
  "scripts/fixtures/snapshot-results.json": "45a4fa4a2f0cf5fa563ba87b8d7ecd91f4931076d6cb52b9b71babafe77fa502",
  "scripts/fixtures/sr-axis-golden.json": "ce9ffb7e96d915c6cfbc4f56edf1373e6fd364db6e970d1872bb05c74a573c7f",
  "scripts/fixtures/sr-week-golden.json": "31dce7f37185a564cdd9d011d1e9f831552a11c44f060e01e6b2b51b48400f04",
  "scripts/fixtures/state-persist-bodies/disabled.json": "76a2e216681abd1a03d7d8e428a201a94140a81f3e269d614615112e61d3279f",
  "scripts/fixtures/state-persist-bodies/failed.json": "2bf9b3684d5739cd3cdce072922f43add13cc903b8dfa021ba26ac45e9b9d6cc",
  "scripts/fixtures/state-persist-bodies/fresh.json": "c2884c247f7c4082d86c87833625a63ddf4443e54ef37fe4476bee1cb943675a",
  "scripts/fixtures/state-persist-bodies/hostile.json": "fd09bc1cbd3db18f7f9ef2d4bc3a4b50826333c38056dbeac34f49e73637ad8e",
  "scripts/fixtures/state-persist-bodies/ok.json": "e5476af8448f17b08059bcd3f95d99504bef17905f7652432750ecbb38503163",
  "scripts/fixtures/state-persist-bodies/recovered.json": "084f840beec9a54fe83c442985ac3f1cd3f82895057bb9edcc22b50d4fcfc50b",
  "scripts/fixtures/state-persist-golden.json": "2188c3adc4be50fdf01443a2ed363d6bc6934d739a8e8bae546dd539ab7cbcbf",
  "scripts/fixtures/weeks-cost-bodies/PROVENANCE.tsv": "e9af88e5c19fe874993b6929bbc0efa68d929c86058a01e9092c354942ca2514",
  "scripts/fixtures/weeks-cost-bodies/SHA256SUMS": "380307e9db7b60e09890d27446fc537fc42d7287987127e4dbd548870c9bbca2",
  "scripts/fixtures/weeks-cost-bodies/decreased.json": "cc412c9d499789f189b4662115149e11fe724d5dd421bf2d92a165caf2674bc0",
  "scripts/fixtures/weeks-cost-bodies/dst-mar-167h.json": "2a1ce67ee73ec4fb01af27a338dd62a1f074a3b8025c0e08ce6df5681094ec9d",
  "scripts/fixtures/weeks-cost-bodies/dst-oct-169h.json": "a6bbf4d8f878fb45e1cfdb52dc14375777d9615f93416a98ec39518597e87604",
  "scripts/fixtures/weeks-cost-bodies/full-57.json": "950db63ac68dae9b61ae665831e66ae40fcf0953116a881df4b90406e574d97b",
  "scripts/fixtures/weeks-cost-bodies/http-statuses.json": "4cd0171c754080c8287a0e23452950a2a290eb6388ddf03340a9d6acae80080e",
  "scripts/fixtures/weeks-cost-bodies/ok-13.json": "6347eea1538c77be0b4e9ae4b311b3ee46209cec5cfd991e43b7b64f89b725b6",
  "scripts/fixtures/weeks-cost-bodies/ok-8.json": "b151cfa289c065d952bbb356b2d16aa663a7065345fc3429617d9de550906180",
  "scripts/fixtures/weeks-cost-bodies/partial-late-monday.json": "babb104c989c0e80e74561c5f55c5a1e2e1469327785dbe1a6fe031c936847b3",
  "scripts/fixtures/weeks-cost-bodies/pending-monday.json": "00fca52db6ae22be84fd271325661acf7e10f1e65ef7d9d14728364c8336960c",
  "scripts/fixtures/weeks-cost-bodies/stale.json": "2c98aeeaca46a984395ef8d7ba1db6bf94a7c67fd0607cf3eeabababe7873a46",
  "scripts/fixtures/weeks-cost-bodies/vacuous-all-unknown.json": "6cf5e24bbe571b37abda6b3e37e1178c28416b655bb5e313a47bd74097f8a56c",
  "scripts/fixtures/weeks-cost-bodies/w53-year-edge.json": "90ab98bee862cf0905e359035e07ae1829853f8a5889d02bf3433ae909580e19",
  "scripts/fixtures/weeks-cost-bodies/young-26.json": "33add72ab3d414ebfcc6e6416412f90ff7da09b0b7c8a25dbff51cfa9fb390a4",
  "scripts/fixtures/weeks-cost-bodies/young-57.json": "91083cc4fc06de36cd5d9d264e0fb7eed03c3054e384537ae8133326cbcd8284",
  "scripts/fixtures/weeks-cost-bodies/zero-kwh.json": "7803ebff90852f08ed8d5d27a7d4c95072aa5c824c15f053c263f3293dee44a5",
  "scripts/fixtures/window-cost-bodies/PROVENANCE.tsv": "f7e6f46679acc972b3394c1e408a92b26d988f68734444bae3f912d11096918e",
  "scripts/fixtures/window-cost-bodies/dst-fall-25h.json": "6adc6ce1e99f2e25b6e8d9bdf71ca8272c0dd419203d4157592a578796fa4556",
  "scripts/fixtures/window-cost-bodies/dst-spring-23h.json": "15d83b51f8ccd7706e0ca050b13c576d2c84d5056170b917816fdf92d0213787",
  "scripts/fixtures/window-cost-bodies/half-cent-50d.json": "b1d4e3e6e8e56e42820e16f94fc80674b9f8b067fc23bb1b9b0650a5d669271e",
  "scripts/fixtures/window-cost-bodies/ok-7d.json": "4c905533ec8fc1d5875ea5b85241d33b6fe624d7d4b84491e6867817c0a17999",
  "scripts/fixtures/window-cost-bodies/ok-single-day.json": "e355cf07afe8903f62e982cdfc78eeb8a12079d85d6f4b2a763556b1aae72c78",
  "scripts/fixtures/window-cost-bodies/partial-late.json": "8781ef57ad401f0b2271757c0e379798d17f6b2f2d49cbac3c5155cc40e1b80d",
  "scripts/fixtures/window-cost-bodies/pending-open.json": "dfb197baa69cfa97d2b22a9ba2ca173eded26866ece12e43ef3b959f6860ce85",
  "scripts/fixtures/window-cost-bodies/unknown-decreased.json": "fb81cd578856c586037bb4c1e0bc10e5f390741f836e3bccf84c2a3582b91355",
  "scripts/fixtures/window-cost-bodies/unknown-missing.json": "21aa04cb15bfe1bdba0e469e5cc7934ae58309429cec31f5d410f9b748464e67",
  "scripts/gen-energy-window-golden.mjs": "93022e01072ebc3389683069134712e4fcdb10d039ab986da891e3d1d032c059",
  "scripts/gen-leaf-dht-golden.mjs": "90964a29ddcdfa9da8405a8e5e37b83183c9d5173e6e748620b2fbcf106d1ee2",
  "scripts/gen-link-health-golden.mjs": "04faed5538734774c5c9d984389111d05a86f6885f8a6c54d350580b914d2961",
  "scripts/gen-midnights-golden.mjs": "d98bba442b580b5e92662e8335216be8eb59a85cadad3ec0c5c8b5616d8408a6",
  "scripts/gen-months-cost-golden.mjs": "b311bfc4244912a6fda643d02086786be7049a3825d4a9c4d30dd26b58d452e8",
  "scripts/gen-relays-golden.mjs": "b5fe8d05342b62ce5c6073e0544b4cbd2f9997f0563b64f14c0790ac250c27f4",
  "scripts/main-harness.mjs": "1ba0e32ba569c254a41c67a4b05343d6dee3a57ddc7b89c991a6a40874753ff1",
  "scripts/raw-html-equiv.mjs": "1d1e6219d593f293540b871d49add7c2cb9506c473523c4270570fa369561dca",
  "src-tauri/build.rs": "487059eaf8a947b80f20a9aacac038a5047b2ad69d2401b827376c67d6fe847f",
  "src-tauri/capabilities/default.json": "c1ba4ac93812a93ff9880baa2eadb805b15d42d284a46b6435b8c62d55028141",
  "src-tauri/icons/128x128.png": "6fbc126020919d496e941ff465af978f141ea7a0c59de1fe769084de4b710bfb",
  "src-tauri/icons/32x32.png": "c8270d81ef4d231f786e939fd9073b0e481f13b083dc3231c17870ca35e5950a",
  "src-tauri/icons/icon.ico": "0fc37255bf4bd18afc83ab6f411492122b936990b58ea80fd77f1b0ff93b1009",
  "src-tauri/icons/icon.png": "6fbc126020919d496e941ff465af978f141ea7a0c59de1fe769084de4b710bfb",
  "src-tauri/src/main.rs": "c656d0e567650470f34e099a9fe9b1a2d176d65fc5979b3f026af2dcf821ad2e",
  "src/billcard.js": "c980aa769953392dd116e748b258ec95dd28fcd45f631b9cb312ab83dbf2181d",
  "src/bus.js": "3dcf3f892745e506769efd93c352b27ed857e21d5023099ee2ea1c6146e618c2",
  "src/continuity.js": "5a057be5a72bae1be95a7b72f92f55d740f01a0ee93eeb5156ba7d51217a7e5f",
  "src/daily-cost.js": "6def6ab36f5e77c5f91b8049073d4ccf705485c77f89267b77b49782f73d58b1",
  "src/days.js": "abe7b77d94ce9a0bcdd9b44f60cfb8ad200d54d8ef0bdeae08df52a0990d5e02",
  "src/dht-continuity.js": "b78853a5fd68aca4ccb087e2cc2834e7343126637afdacec5a2593ffcb95cac7",
  "src/dht-history.js": "7aa9337633acf1e48c436b0a11b338213eb3fa7784a0bcfed8ba940e926362c3",
  "src/dht-stats.js": "9f2a8f0377853b97744f46ef89d8093d343fcb621ecbfd38b3d615cd36c91394",
  "src/energy-cost.js": "56b75801f72c960f666efb9a66bd2ad203c6ee7c469b875fc28d04e7f2e3e796",
  "src/energy-daily.js": "1e6acb4b589dc38be9a730125d2f85852d9c9d8b02981f1c14497222a1ad0e06",
  "src/energy-months.js": "6bba47a180163bad184e0eb70b52ce887a5faf7471c22cc45eaf499143c4a9e7",
  "src/energy-weeks.js": "554e11073148ba71349a0340b8179672073fbaf87e6bdc83ef21e83a6bb1c46a",
  "src/energy-window.js": "e4aaa83db838e51630037d3ae5fee0bf9f71696f0158bbccdb9bcf9a8ab0138c",
  "src/errtext.js": "6118f15b93f767c36bab89a6928eb3aa06d2aebbcadb6e957d05df02a32c7d62",
  "src/eurh.js": "8635f5c6b8dcb90ef93667bf75f4b8503bb42ddafb83cf665e435c12b42eaa65",
  "src/hours-cost.js": "29c39a7da9fa4d37de03022fb04bae69b75004a7d082842ae00dfc892e36e8d1",
  "src/hours.js": "2c9baa2be974fca049bb3d591fc4e69ae2dc76d867cebbd7606df2dce5ef17a9",
  "src/ingest.js": "c9e207c21e3ff83e47ffceed98a94b6cc5ec0f749ea996a68e0fc4611e9fdb02",
  "src/inputs.js": "441d486501f2d4aaa44e6fa3fa7b2cb16a2cfce1ebab1aea03dcd7b2071b0bc9",
  "src/integrity-card.js": "eece2353962592c5c178fefc0b24858b8b0385b5ee45c714e854bfabc6aaad85",
  "src/leaves-age.js": "c0f2e5ea4046bca856fdea40c5e69ca86b11e38fc542c8d0e2ce2d08194d6a4a",
  "src/led-mode.js": "4263f3733df9d46438d6f55e6af1b5aa0241cfa7b739694a8846dbec9bd15467",
  "src/link-health-transitions.js": "8248998d02ced3cc557fc1c47d591a61300a505484ba63a7300714b676834720",
  "src/link-health.js": "820b8cb5ad42c57b4334e5de6c578be5ec3ec4029fb437e0cc69eafdf8c647e7",
  "src/loadshed-dryrun-active.js": "90ec62d9e713fb07c80cb7dbbad82649474e0c85f377285b8d2526b8eae5a9b5",
  "src/loadshed-dryrun-table.js": "63fa7f4af72c89b721c9a53db25e3bf7ce8f3fc0443c1433087dbaf7ed0a08d5",
  "src/loadshed-summary.js": "847353d72d85605967d2eee181e8a55de41e285bf7c272f3647ca1d3287d4034",
  "src/loadshed.js": "c21e2817777f19d78733144bc60b37e9a73d197b491eb49b5c6abbf2d9da58bb",
  "src/midnights.js": "b7367abc776073f5830e8cd609a4d5241f9229e3a5c9649aa106f2e5794900d9",
  "src/months-cost.js": "feba188dd66f8dd43001335a7ab4ab26a66b4b6a6f41d462a74c3cb8b9527224",
  "src/mystique-energy-pending.js": "ddd7df4b46bdb96c6f0479265c55208c5090c94bfef1c0f8d77ec63da2ed7e9c",
  "src/nearlimit.js": "f699c6240a6a33bb07d1b5b867fd29842e0621a9e7ee5f3eb942df8b66e71f29",
  "src/offline.js": "bd5699082805041e9e84c36c07516db3addd0d81903e71491db9a60b9dc3bfe6",
  "src/peak.js": "d464499ca088f4c35c856a2e35bee1c943d54fbc710e1be6731fa9926e124c4b",
  "src/power-continuity-gaps.js": "7a36b77ee0681b64fa39b4b201b45545af1a5a45a7f7b7b83c804805cf7dd93a",
  "src/power-stats.js": "32d3b0e2b5daed36389f23384dd3a94adab46e2e190059e0e848bcf8a707ea57",
  "src/relays.js": "6d3c8862d047b8e22fc600fa8791828c7470224b76d2c3acb7bcdcb463d968e9",
  "src/state-persist.js": "e98284ff864f4cdcf6cfbcea1aa4d399b8ffe626ddfba170b552be00d6b1ff28",
  "src/weeks-cost.js": "55d1c5d752f55f066b5d4860944994d5e219f10edd71a143f346a9921f59923e",
  "src/window-cost.js": "930e79e9aac9e094510ecc5545bd691341203ef8410496c91ea7a021220d7412",
};

const sha = (b) => crypto.createHash("sha256").update(b).digest("hex");
const J = (v) => JSON.stringify(v);
const clone = (v) => JSON.parse(J(v));
const want = (got, exp, what) => { if (J(got) !== J(exp)) throw new Error(what + ": got " + J(got) + " want " + J(exp)); };
const ok = (c, what) => { if (!c) throw new Error(what || "assertion"); };

function tree(root) {
  const rd = (rel) => {
    const p = path.join(root, rel);
    if (!fs.existsSync(p)) throw new Error(rel + " absent");
    return fs.readFileSync(p, "utf8");
  };
  const raw = (rel) => {
    const p = path.join(root, rel);
    if (!fs.existsSync(p)) throw new Error(rel + " absent");
    return fs.readFileSync(p);
  };
  const fix = (n) => JSON.parse(rd("scripts/fixtures/link-health-sessions-bodies/" + n + (n.endsWith(".json") ? "" : ".json")));
  return { root, rd, raw, fix };
}

function matchSel(n, sel) {
  if (sel.startsWith("#")) return n.id === sel.slice(1) || (n.attrs && n.attrs.id === sel.slice(1));
  if (sel.startsWith(".")) return (" " + (n.className || "") + " ").includes(" " + sel.slice(1) + " ");
  if (sel.startsWith("[")) {
    const key = sel.slice(1, -1).split("=")[0];
    return n.getAttribute(key) != null;
  }
  return n.tag === sel;
}

function el(tag) {
  const listeners = {};
  const node = {
    tag, id: "", children: [], attrs: {}, style: {}, className: "", textContent: "", parent: null, hidden: false,
    ownerDocument: null, firstChild: null,
    setAttribute(k, v) { this.attrs[k] = String(v); if (k === "id") this.id = String(v); },
    getAttribute(k) { return Object.prototype.hasOwnProperty.call(this.attrs, k) ? this.attrs[k] : null; },
    hasAttribute(k) { return Object.prototype.hasOwnProperty.call(this.attrs, k); },
    removeAttribute(k) { delete this.attrs[k]; },
    appendChild(c) { c.parent = this; this.children.push(c); this.firstChild = this.children[0] || null; return c; },
    removeChild(c) { const i = this.children.indexOf(c); if (i >= 0) this.children.splice(i, 1); this.firstChild = this.children[0] || null; return c; },
    replaceChildren(...nodes) { this.children = nodes.slice(); for (const c of nodes) c.parent = this; this.firstChild = this.children[0] || null; this.textContent = ""; },
    querySelector(sel) { const all = this.querySelectorAll(sel); return all.length ? all[0] : null; },
    querySelectorAll(sel) {
      const out = [];
      const walk = (n) => {
        if (n !== node && matchSel(n, sel)) out.push(n);
        for (const c of n.children || []) walk(c);
      };
      walk(node);
      return out;
    },
    addEventListener(t, f) { (listeners[t] ||= []).push(f); },
    removeEventListener(t, f) { listeners[t] = (listeners[t] || []).filter((x) => x !== f); },
  };
  Object.defineProperty(node, "innerHTML", { set() { throw new Error("innerHTML"); }, get() { return ""; } });
  Object.defineProperty(node, "outerHTML", { set() { throw new Error("outerHTML"); }, get() { return ""; } });
  node.insertAdjacentHTML = () => { throw new Error("insertAdjacentHTML"); };
  return node;
}

function walkText(n, acc) {
  if (n.textContent) acc.push(n.textContent);
  for (const c of n.children || []) walkText(c, acc);
  return acc;
}

function walkTags(n, acc) {
  acc.push(n.tag);
  for (const c of n.children || []) walkTags(c, acc);
  return acc;
}

const models = new Map();
function modelFromSrc(src, filename) {
  const c = {
    console, Intl, Date, Number, Math, JSON, Object, Array, String, Error, TypeError, RangeError, Promise, Map,
    setTimeout, clearTimeout, performance: { now: () => 0 }, globalThis: null,
  };
  c.globalThis = c;
  c.window = c;
  c.document = {
    hidden: false, visibilityState: "visible", readyState: "complete",
    createElement: (tag) => { const n = el(tag); n.ownerDocument = c.document; return n; },
    addEventListener() {}, removeEventListener() {},
  };
  vm.createContext(c);
  vm.runInContext(src, c, { filename: filename || "link-health-sessions.js" });
  if (!c.LinkHealthSessions) throw new Error("window.LinkHealthSessions absent");
  return c.LinkHealthSessions;
}
function model(T) {
  if (models.has(T.root)) return models.get(T.root);
  const loaded = modelFromSrc(T.rd("src/link-health-sessions.js"), "link-health-sessions.js");
  models.set(T.root, loaded);
  return loaded;
}

function envOk(m, body, windowS, limit) {
  return m.fromInvoke({ code: 200, body, reason: null, detailKind: null }, windowS, limit);
}

function viewOf(m, name, T) {
  const q = WANT_QUERY[name];
  const body = T.fix(name);
  const st = m.stepLinkHealthSessions(m.createLinkHealthSessionsState(), envOk(m, body, q[0], q[1]));
  return { state: st, view: m.buildLinkHealthSessionsView(st) };
}

function makeHost() {
  const host = el("details");
  host.id = "sabretooth-link-sessions";
  host.setAttribute("id", "sabretooth-link-sessions");
  host.ownerDocument = { createElement: (tag) => { const n = el(tag); n.ownerDocument = host.ownerDocument; return n; } };
  const summary = el("summary");
  summary.textContent = "Sabretooth link sessions \u00b7 loading\u2026";
  host.appendChild(summary);
  const body = el("div");
  body.className = "ls-body";
  host.appendChild(body);
  return host;
}

function rowDLSS1(T) {
  const src = T.rd("src/link-health-sessions.js");
  ok(src.length > 0, "src/link-health-sessions.js exists");
  ok(!src.includes(TOPIC_PREFIX), "zero topic prefix");
  ok(!TARIFF.test(src), "zero tariff constants");
  ok(!RED_AMBER.test(src), "zero red/amber hexes");
  const m = model(T);
  want(m.SESSIONS_POLL_MS, 30000, "SESSIONS_POLL_MS");
  want(m.OPACITY_KEPT, 0.6, "OPACITY_KEPT");
}

function rowDLSS2(T) {
  for (const n of FIXTURES) {
    const buf = T.raw("scripts/fixtures/link-health-sessions-bodies/" + n + ".json");
    want(buf.length, FIXTURE_BYTES[n], n + " bytes");
    ok(!buf.includes(0x0a), n + " nl=false");
    ok(!buf.includes(0x0d), n + " cr=false");
    want(sha(buf), FIXTURE_SHA[n], n + " sha");
  }
  const tsv = T.rd("scripts/fixtures/link-health-sessions-bodies/PROVENANCE.tsv");
  const lines = tsv.split("\n").filter((l) => l.length);
  want(lines.length, 11, "header + 10 rows");
  ok(lines[0].includes("sha256") && lines[0].includes("commit"), "provenance header");
  for (let i = 0; i < FIXTURES.length; i++) {
    const cols = lines[i + 1].split("\t");
    want(cols[0], FIXTURES[i] + ".json", "row file " + i);
    ok(cols.includes(PIN) || (cols[2] === PIN), "pin " + FIXTURES[i]);
    ok(lines[i + 1].includes(PIN), "commit pin " + FIXTURES[i]);
    ok(lines[i + 1].includes(FIXTURE_SHA[FIXTURES[i]]), "sha pin " + FIXTURES[i]);
    ok(lines[i + 1].includes("magneto-api") || lines[i + 1].includes("hcm1989/magneto-api"), "repo " + FIXTURES[i]);
  }
}

function rowDLSS3(T) {
  const m = model(T);
  for (const n of FIXTURES_200) {
    const raw = T.fix(n);
    const q = WANT_QUERY[n];
    const got = m.normalizeLinkHealthSessions(raw, q[0], q[1]);
    ok(got && got.ok === true, n + " accepted");
    want(got.data.schema_version, raw.schema_version, n + " schema");
    want(got.data.source, raw.source, n + " source");
    want(got.data.topic, raw.topic, n + " topic");
    want(got.data.window_s, raw.window_s, n + " window");
    want(got.data.limit, raw.limit, n + " limit");
    want(got.data.total_sessions, raw.total_sessions, n + " total");
    want(got.data.sessions.length, raw.sessions.length, n + " sessions");
    want(got.data.summary, raw.summary, n + " summary");
    want(got.data.open_session, raw.open_session, n + " open");
    want(got.data.counter, raw.counter, n + " counter");
    want(got.data.api_mqtt, raw.api_mqtt, n + " api_mqtt");
  }
}

function rowDLSS4(T) {
  const m = model(T);
  const base = T.fix("03_three_sessions_newest_first");
  const reject = (mut, label) => {
    const body = clone(base);
    mut(body);
    const got = m.normalizeLinkHealthSessions(body, 86400, 200);
    ok(!got || got.ok !== true, "reject " + label);
  };
  reject((b) => { delete b.topic; }, "missing top key");
  reject((b) => { b.extra = 1; }, "extra top key");
  reject((b) => { delete b.summary.min_s; }, "missing summary key");
  reject((b) => { b.summary.extra = 1; }, "extra summary key");
  reject((b) => { delete b.sessions[0].seq; }, "missing item key");
  reject((b) => { b.sessions[0].extra = 1; }, "extra item key");
  reject((b) => { b.open_session = { started_at: "2026-12-23T23:59:30+00:00", started_t: 1 }; }, "open keys");
  reject((b) => { delete b.counter.boot_t; }, "missing counter key");
  reject((b) => { b.counter.extra = 1; }, "extra counter key");
  reject((b) => { delete b.api_mqtt.link; }, "missing api_mqtt key");
  reject((b) => { b.api_mqtt.extra = 1; }, "extra api_mqtt key");
  reject((b) => { b.schema_version = 2; }, "schema_version !== 1");
  reject((b) => { b.source = "other"; }, "wrong source");
  reject((b) => { b.order = "oldest_first"; }, "wrong order");
  reject((b) => { b.state = "broken"; }, "unknown state");
  reject((b) => { b.stale_reason = "other"; }, "unknown stale_reason");
  reject((b) => { b.covered_s = b.window_s + 1; }, "covered_s > window_s");
  reject((b) => { b.complete = false; }, "complete mismatch");
  reject((b) => { b.returned = 2; }, "returned !== sessions.length");
  reject((b) => { b.truncated = true; }, "truncated mismatch");
  reject((b) => { b.summary.complete = 2; }, "summary.complete !== total_sessions");
  const empty = clone(T.fix("02_baseline_online_only"));
  empty.summary.last_s = 1;
  ok(m.normalizeLinkHealthSessions(empty, 86400, 200).ok !== true, "non-null summary stats when total_sessions === 0");
  reject((b) => { b.summary.min_s = 30; b.summary.median_s = 20; b.summary.last_s = 40; b.summary.max_s = 50; }, "min_s > median_s");
  reject((b) => { b.summary.median_s = 60; b.summary.max_s = 50; b.summary.last_s = 40; b.summary.min_s = 4.8; }, "median_s > max_s");
  reject((b) => { b.api_mqtt.link = "up"; b.api_mqtt.down_for_s = 1; }, "up with down_for_s");
  reject((b) => { b.counter.memory_only = false; }, "memory_only false");
  reject((b) => { b.counter.reset_on_restart = false; }, "reset_on_restart false");
  reject((b) => { b.sessions[0].seq = 1; b.sessions[1].seq = 2; b.sessions[2].seq = 3; }, "ascending seq");
  reject((b) => { b.sessions[1].seq = 3; }, "non-contiguous seq");
  reject((b) => { b.sessions[0].started_t = b.sessions[0].ended_t + 1; }, "started_t > ended_t");
}

function rowDLSS5(T) {
  const m = model(T);
  const body = T.fix("03_three_sessions_newest_first");
  const ok200 = m.fromInvoke({ code: 200, body, reason: null, detailKind: null }, 86400, 200);
  ok(ok200.ok === true && ok200.data.total_sessions === 3, "200 valid");
  const bad = m.fromInvoke({ code: 200, body: { schema_version: 1 }, reason: null, detailKind: null }, 86400, 200);
  want(bad.kind, "bad_reply", "200 invalid");
  want(m.fromInvoke({ code: null, body: null, reason: "token_unset", detailKind: null }).kind, "token", "token client");
  const srv = m.fromInvoke({ code: 500, body: null, reason: "token_unset", detailKind: "server_token" });
  want(srv.kind, "token", "token server");
  ok(String(srv.error).includes("API") || srv.error !== m.TOKEN_UNSET, "server_token distinguished");
  want(m.fromInvoke({ code: 401, body: null, reason: "unauthorized", detailKind: null }).kind, "unauthorized", "unauthorized");
  want(m.fromInvoke({ code: 404, body: null, reason: "not_found", detailKind: null }).kind, "notfound", "not_found");
  want(m.fromInvoke({ code: 404, body: null, reason: "not_found", detailKind: null }).error, "link-health sessions need magneto-api 0.137.0", "404 text");
  want(m.fromInvoke({ code: 422, body: null, reason: "invalid_query", detailKind: null }).kind, "invalid_query", "422");
  want(m.fromInvoke({ code: 422, body: null, reason: "invalid_query", detailKind: null }).error, "link-health sessions: query rejected by the API (HTTP 422)", "422 text");
  want(m.fromInvoke({ code: null, body: null, reason: "invalid_window", detailKind: null }).kind, "invalid_query", "invalid_window");
  want(m.fromInvoke({ code: null, body: null, reason: "invalid_limit", detailKind: null }).kind, "invalid_query", "invalid_limit");
  want(m.fromInvoke({ code: 503, body: null, reason: "waiting", detailKind: null }).kind, "waiting", "waiting");
  want(m.fromInvoke({ code: 200, body: null, reason: "bad_json", detailKind: null }).kind, "bad_reply", "bad_json");
  want(m.fromInvoke({ code: null, body: null, reason: "timeout", detailKind: null }).kind, "offline", "timeout");
  want(m.fromInvoke({ code: null, body: null, reason: "unreachable", detailKind: null }).kind, "offline", "unreachable");
  want(m.fromInvoke({ code: 502, body: null, reason: "http_error", detailKind: null }).kind, "offline", "http_error");
}

function rowDLSS6(T) {
  const m = model(T);
  want(m.buildLinkHealthSessionsView(m.createLinkHealthSessionsState()).summary, "Sabretooth link sessions \u00b7 loading\u2026", "loading");
  for (const n of FIXTURES_200) {
    want(viewOf(m, n, T).view.summary, SUMMARY_EXACT[n], n + " summary");
  }
  const coldErr = m.stepLinkHealthSessions(m.createLinkHealthSessionsState(), m.fromInvoke({ code: null, body: null, reason: "unreachable", detailKind: null }));
  ok(m.buildLinkHealthSessionsView(coldErr).summary.startsWith("Sabretooth link sessions \u00b7 "), "cold error prefix");
  const warm = viewOf(m, "03_three_sessions_newest_first", T).state;
  const kept = m.stepLinkHealthSessions(warm, m.fromInvoke({ code: 401, body: null, reason: "unauthorized", detailKind: null }));
  ok(m.buildLinkHealthSessionsView(kept).summary.endsWith(" \u00b7 kept"), "kept suffix");
}

function rowDLSS7(T) {
  const m = model(T);
  const good = viewOf(m, "03_three_sessions_newest_first", T).state;
  const kinds = [
    { code: null, body: null, reason: "token_unset", detailKind: null },
    { code: 401, body: null, reason: "unauthorized", detailKind: null },
    { code: 404, body: null, reason: "not_found", detailKind: null },
    { code: 422, body: null, reason: "invalid_query", detailKind: null },
    { code: 503, body: null, reason: "waiting", detailKind: null },
    { code: 200, body: null, reason: "bad_json", detailKind: null },
    { code: null, body: null, reason: "unreachable", detailKind: null },
  ];
  for (const env of kinds) {
    const st = m.stepLinkHealthSessions(good, m.fromInvoke(env, 86400, 200));
    ok(st.kept === true && st.data && st.data.total_sessions === 3, "kept on " + env.reason);
    const view = m.buildLinkHealthSessionsView(st);
    want(view.opacity, 0.6, "opacity " + env.reason);
    const rec = m.stepLinkHealthSessions(st, envOk(m, T.fix("03_three_sessions_newest_first"), 86400, 200));
    ok(rec.kept === false, "recovery " + env.reason);
  }
}

function rowDLSS8(T) {
  const m = model(T);
  const empty = viewOf(m, "02_baseline_online_only", T);
  const host = makeHost();
  m.renderLinkHealthSessions(host, empty.view);
  const text = walkText(host, []).join(" | ");
  ok(text.includes("\u2014"), "null stats dash");
  ok(empty.view.rows.some((r) => r.label === "Last / Min / Median / Max" && r.value === "\u2014 / \u2014 / \u2014 / \u2014"), "null summary stats exact dash");
  ok(empty.view.rows.some((r) => r.label === "Open session" && r.value === "\u2014"), "null open dash");
  const three = viewOf(m, "03_three_sessions_newest_first", T);
  const host3 = makeHost();
  m.renderLinkHealthSessions(host3, three.view);
  const t3 = walkText(host3, []).join(" ");
  ok(t3.includes("(Lisbon)"), "Lisbon label");
  ok(three.view.table[0].seq === 3 && three.view.table[1].seq === 2 && three.view.table[2].seq === 1, "newest_first rows");
  const cold = viewOf(m, "01_cold_start_empty", T);
  ok(cold.view.emptyNote.includes("waiting for first Sabretooth status"), "cold empty note");
  ok(empty.view.emptyNote.includes("no completed sessions in this window"), "zero complete note");
  const gap = viewOf(m, "08_api_gap_not_complete", T);
  ok(gap.view.emptyNote.includes("API MQTT gap"), "api gap note");
  ok(walkText(host3, []).join(" ").includes("Memory-only tracker (resets on API restart; completed online sessions only)."), "footer");
}

function rowDLSS9(T) {
  const m = model(T);
  const src = T.rd("src/link-health-sessions.js");
  ok(!src.includes("innerHTML") && !src.includes("outerHTML") && !src.includes("insertAdjacentHTML"), "no raw html sinks");
  const view = viewOf(m, "03_three_sessions_newest_first", T).view;
  view.table[0].started = "<img src=x onerror=alert(9)>";
  const host = makeHost();
  m.renderLinkHealthSessions(host, view);
  const tags = walkTags(host, []);
  ok(!tags.includes("img") && !tags.includes("button") && !tags.includes("input") && !tags.includes("form"), "no hostile nodes");
  ok(walkText(host, []).join(" ").includes("<img src=x onerror=alert(9)>"), "hostile text literal");
}

function rowDLSS10(T) {
  const html = T.rd("src/index.html");
  const m = /<details id="sabretooth-link-sessions"([^>]*)>/.exec(html);
  ok(m, "details present");
  ok(!/\sopen\b/.test(m[1]), "collapsed by default");
  ok(m[1].includes('data-link-health-sessions="1"'), "data-link-health-sessions");
  ok(!/\sstyle="/.test(m[0]), "no inline style");
  const line = html.split("\n").find((l) => l.includes('id="sabretooth-link-sessions"'));
  ok(line && line.includes("</details>"), "single line details");
}

function rowDLSS11(T) {
  const html = T.rd("src/index.html");
  if (!html.includes('id="sabretooth-link-sessions"')) throw new Error("DLSS11 sabretooth-link-sessions absent");
  const ids = html.split('id="sabretooth-link-sessions"').length - 1;
  want(ids, 1, "id once");
  const dataCount = html.split('data-link-health-sessions="1"').length - 1;
  want(dataCount, 1, "data once");
  const iGroup = html.indexOf('<details class="mg-group" aria-label="Sabretooth" open>');
  const iGrid = html.indexOf('<div class="mg-grid">', iGroup);
  const iDet = html.indexOf('id="sabretooth-link-sessions"');
  const iClose = html.indexOf("      </div>\n      </details>", iGroup);
  ok(iGroup >= 0 && iGrid > iGroup && iDet > iGrid && iClose > iDet, "inside Sabretooth group grid");
  const lines = html.split("\n");
  let hits = 0;
  for (let i = 0; i < lines.length - 6; i++) {
    if (SLOT_LINES.every((s, k) => lines[i + k] === s)) hits += 1;
  }
  want(hits, 1, "literal seven-line Slot A block");
  const iTrans = html.indexOf('<section id="link-health-transitions"');
  const iSlot = html.indexOf(SLOT_LINES[2]);
  ok(iTrans >= 0 && iSlot > iTrans, "after transitions");
  const between = html.slice(iTrans, iSlot);
  want((between.match(/<section/g) || []).length, 1, "zero intervening section tags");
  ok(html.includes("<title>Magneto \u2014 v0.31.2</title>"), "title");
  ok(html.includes("<h1>Magneto \u2014 v0.31.2</h1>"), "h1");
  ok(html.includes("desktop v0.31.2)"), "subtitle");
}

function rowDLSS12(T) {
  const raw = T.rd("src/index.html");
  want((raw.match(/\sstyle="/g) || []).length, 19, "19 style attrs");
  ok(raw.includes("#sabretooth-link-sessions"), "css host");
  const css = raw.slice(raw.indexOf("#sabretooth-link-sessions"), raw.indexOf("#sabretooth-link-sessions") + 1200);
  ok(css.includes("#e5e7eb") && css.includes("#9ca3af") && css.includes("#6b7280"), "greys-only hexes");
  ok(!RED_AMBER.test(css), "no red/amber in sessions css");
  const details = /<details id="sabretooth-link-sessions"[^>]*>/.exec(raw);
  ok(details && !/\sstyle="/.test(details[0]), "details has no inline style");
  const conf = T.rd("src-tauri/tauri.conf.json");
  ok(conf.includes("csp") || conf.includes("CSP") || conf.includes("security"), "csp present");
}

function rowDLSS13(T) {
  const main = T.rd("src/main.js");
  if (!main.includes("v1.142 link-health-sessions wiring begin")) throw new Error("DLSS13 no v1.142 link-health-sessions wiring in src/main.js");
  const begin = main.indexOf("v1.142 link-health-sessions wiring begin");
  const end = main.indexOf("v1.142 link-health-sessions wiring end");
  const block = main.slice(begin, end);
  ok(block.includes('invoke("fetch_sabretooth_link_health_sessions"'), "invoke");
  ok(block.includes("windowS: 86400") && block.includes("limit: 200"), "bounded defaults");
  ok(!block.includes("window_s: 86400"), "invoke rejects snake_case window_s");
  want((block.match(/invoke\(/g) || []).length, 1, "one invoke");
  ok(!block.includes("magneto-refresh") && !block.includes("12000") && !block.includes("12_000"), "never hooked into 12 s tick");
  const html = T.rd("src/index.html");
  const scripts = [...html.matchAll(/<script src="([^"]+)"><\/script>/g)].map((mm) => mm[1]);
  want(scripts.filter((s) => s === "link-health-sessions.js").length, 1, "script once");
  ok(scripts.indexOf("link-health-transitions.js") + 1 === scripts.indexOf("link-health-sessions.js"), "script after link-health-transitions.js");
}

function httpGet(port, pathname, token) {
  return new Promise((resolve, reject) => {
    const req = http.request({ host: "127.0.0.1", port, path: pathname, method: "GET", headers: token ? { Authorization: "Bearer " + token } : {} }, (res) => {
      const chunks = [];
      res.on("data", (c) => chunks.push(c));
      res.on("end", () => resolve({ status: res.statusCode, body: Buffer.concat(chunks) }));
    });
    req.on("error", reject);
    req.end();
  });
}

async function loadFake(T) {
  const href = path.join(T.root, "scripts/fake-magneto-api-v1142.mjs");
  return import(href + "?t=" + Date.now());
}

async function rowDLSS14(T) {
  const fakeSrc = T.rd("scripts/fake-magneto-api-v1142.mjs");
  ok(fakeSrc.includes('const HOST = "127.0.0.1"'), "fake binds loopback");
  ok(fakeSrc.includes(DUMMY), "dummy token named");
  const mod = await loadFake(T);
  const server = await mod.listenFake("03_three_sessions_newest_first", 0, "127.0.0.1");
  const port = server.address().port;
  try {
    want(server.address().address, "127.0.0.1", "loopback bind");
    for (const n of FIXTURES_200) {
      server.setMode(n);
      const q = WANT_QUERY[n];
      const got = await httpGet(port, "/telemetry/sabretooth/link-health/sessions?window_s=" + q[0] + "&limit=" + q[1], DUMMY);
      want(got.status, 200, n + " status");
      want(sha(got.body), FIXTURE_SHA[n], n + " body sha");
    }
    server.setMode("401");
    want(sha((await httpGet(port, "/telemetry/sabretooth/link-health/sessions?window_s=86400&limit=200", DUMMY)).body), FIXTURE_SHA["09_unauthorized_missing_header"], "401 sha");
    server.setMode("invalid_token");
    want(sha((await httpGet(port, "/telemetry/sabretooth/link-health/sessions?window_s=86400&limit=200", DUMMY)).body), FIXTURE_SHA["10_unauthorized_invalid_token"], "invalid token sha");
    server.setMode("404");
    want((await httpGet(port, "/telemetry/sabretooth/link-health/sessions?window_s=86400&limit=200", DUMMY)).status, 404, "404");
    server.setMode("422");
    want((await httpGet(port, "/telemetry/sabretooth/link-health/sessions?window_s=86400&limit=200", DUMMY)).status, 422, "422");
    server.setMode("500");
    want((await httpGet(port, "/telemetry/sabretooth/link-health/sessions?window_s=86400&limit=200", DUMMY)).status, 500, "500");
    server.setMode("503");
    want((await httpGet(port, "/telemetry/sabretooth/link-health/sessions?window_s=86400&limit=200", DUMMY)).status, 503, "503");
    server.setMode("badjson");
    want((await httpGet(port, "/telemetry/sabretooth/link-health/sessions?window_s=86400&limit=200", DUMMY)).body.toString("utf8"), "{", "badjson");
    server.setMode("schema2");
    const s2 = JSON.parse((await httpGet(port, "/telemetry/sabretooth/link-health/sessions?window_s=86400&limit=200", DUMMY)).body.toString("utf8"));
    want(s2.schema_version, 2, "schema2 mode");
    server.setMode("03_three_sessions_newest_first");
    want((await httpGet(port, "/telemetry/sabretooth/link-health/sessions?window_s=86400&limit=200", "")).status, 401, "missing bearer");
    want((await httpGet(port, "/telemetry/sabretooth/link-health/sessions?window_s=1&limit=200", DUMMY)).status, 422, "bad window");
  } finally {
    await new Promise((r) => server.close(r));
  }
}

function rowDLSS15(T) {
  const pkg = JSON.parse(T.rd("package.json"));
  const conf = JSON.parse(T.rd("src-tauri/tauri.conf.json"));
  want(pkg.version, "0.31.2", "package");
  want(conf.version, "0.31.2", "tauri");
  ok(/version = "0\.31\.2"/.test(T.rd("src-tauri/Cargo.toml")), "cargo");
  const lock = T.rd("src-tauri/Cargo.lock");
  const m = /\n\[\[package\]\]\nname = "magneto-desktop"\nversion = "([^"]*)"\n/.exec(lock);
  want(m && m[1], "0.31.2", "lock");
  ok(T.rd("src/index.html").includes("v0.31.2"), "html version");
  ok(!pkg.dependencies && Object.keys(pkg.devDependencies || {}).join() === "@tauri-apps/cli", "no new deps");
}

function rowDLSS16(T) {
  const lib = T.rd("src-tauri/src/lib.rs");
  if (!/async fn fetch_sabretooth_link_health_sessions\(window_s: i64, limit: i64\)/.test(lib)) throw new Error("DLSS16 fetch_sabretooth_link_health_sessions absent");
  ok(lib.includes('LINK_HEALTH_SESSIONS_PATH: &str = "/telemetry/sabretooth/link-health/sessions"'), "path const");
  ok(lib.includes("fn link_health_sessions_window_ok"), "window helper");
  ok(lib.includes("fn link_health_sessions_limit_ok"), "limit helper");
  const fn = (lib.match(/async fn fetch_sabretooth_link_health_sessions\(window_s: i64, limit: i64\)[\s\S]*?\n\}/) || [""])[0];
  ok(fn.includes(".get(") && !fn.includes(".post("), "GET only");
  const tokAt = fn.indexOf("token()");
  const winAt = fn.indexOf("link_health_sessions_window_ok");
  ok(tokAt >= 0 && winAt > tokAt, "token before range");
  const gh = lib.slice(lib.indexOf("generate_handler!"), lib.indexOf("]", lib.indexOf("generate_handler!")));
  if (!gh.includes("fetch_sabretooth_link_health_sessions")) throw new Error("DLSS16 command not registered");
  const cmds = [...gh.matchAll(/fetch_[a-z0-9_]+/g)].map((mm) => mm[0]);
  want(cmds.length, 46, "46 commands");
  ok(!lib.includes(TOPIC_PREFIX), "no topic in rust");
  const tests = lib.slice(lib.indexOf("mod link_health_sessions_tests"));
  ok(tests.includes('set_var("MAGNETO_API_TOKEN", "")'), "token unset uses empty string");
  ok(!tests.includes("remove_var"), "zero remove_var");
}

async function rowDLSS17(T) {
  const m = model(T);
  const body = T.fix("03_three_sessions_newest_first");
  let fetches = 0;
  const pending = [];
  const timers = [];
  const views = [];
  const doc = {
    visibilityState: "visible", listeners: {},
    addEventListener(t, f) { (this.listeners[t] ||= []).push(f); },
    removeEventListener(t, f) { this.listeners[t] = (this.listeners[t] || []).filter((x) => x !== f); },
  };
  const ctrl = m.createLinkHealthSessionsPoller({
    fetchFn: () => { fetches += 1; return new Promise((resolve) => pending.push(resolve)); },
    onView: (v) => views.push(v),
    doc,
    setTimeoutFn: (fn, ms) => { timers.push({ fn, ms }); return timers.length; },
    clearTimeoutFn: () => { timers.length = 0; },
  });
  const startP = ctrl.start();
  await Promise.resolve();
  want(fetches, 1, "fetch at start");
  want(timers.length, 0, "no timer while first fetch in flight");
  for (const f of doc.listeners.visibilitychange || []) f();
  await Promise.resolve();
  want(fetches, 2, "overlap kick");
  pending[1](envOk(m, T.fix("06_open_session_in_progress"), 86400, 200));
  await Promise.resolve();
  await Promise.resolve();
  want(ctrl.getState().data.open_session !== null, true, "newer applied");
  pending[0](envOk(m, body, 86400, 200));
  await startP;
  await Promise.resolve();
  want(ctrl.getState().data.open_session !== null, true, "stale dropped");
  want(timers[0] && timers[0].ms, 30000, "30 s chain");
  const src = T.rd("src/link-health-sessions.js");
  ok(!src.includes("setInterval"), "zero setInterval");
  ctrl.stop();
  const after = fetches;
  doc.visibilityState = "visible";
  for (const f of doc.listeners.visibilitychange || []) f();
  await Promise.resolve();
  want(fetches, after, "stop ends chain");
  want((doc.listeners.visibilitychange || []).length, 0, "listener removed");
}

async function rowDLSS18(T) {
  const m = model(T);
  const body = T.fix("03_three_sessions_newest_first");
  let fetches = 0;
  const pending = [];
  const timers = [];
  const doc = {
    visibilityState: "hidden", listeners: {},
    addEventListener(t, f) { (this.listeners[t] ||= []).push(f); },
    removeEventListener(t, f) { this.listeners[t] = (this.listeners[t] || []).filter((x) => x !== f); },
  };
  const ctrl = m.createLinkHealthSessionsPoller({
    fetchFn: () => { fetches += 1; return new Promise((resolve) => pending.push(resolve)); },
    onView: () => {},
    doc,
    setTimeoutFn: (fn, ms) => { timers.push({ fn, ms }); return timers.length; },
    clearTimeoutFn: () => { timers.length = 0; },
  });
  const startP = ctrl.start();
  const syncFetches = fetches;
  const syncTimers = timers.length;
  if (pending.length) pending[0](envOk(m, body, 86400, 200));
  await Promise.resolve();
  await startP;
  if (syncFetches !== 0) throw new Error("DLSS18 FAIL hidden start fetched");
  if (syncTimers !== 0) throw new Error("DLSS18 FAIL hidden start scheduled timer");
  want(fetches, 0, "still zero after await");
  doc.visibilityState = "visible";
  for (const f of doc.listeners.visibilitychange || []) f();
  await Promise.resolve();
  if (fetches < 1) throw new Error("DLSS18 FAIL visible kick absent");
  if (!pending.length) throw new Error("DLSS18 FAIL pending fetch absent");
  pending[pending.length - 1](envOk(m, body, 86400, 200));
  await Promise.resolve();
  await Promise.resolve();
  ctrl.stop();
}

function frozenBytes(T, rel) {
  if (rel.startsWith("src-tauri/icons/") && rel.endsWith(".png") && fs.existsSync(path.join(T.root, ".git"))) {
    const shown = spawnSync("git", ["-C", T.root, "show", "HEAD:" + rel], { encoding: "buffer", maxBuffer: 16 << 20 });
    if (shown.status === 0 && shown.stdout && shown.stdout.length) return shown.stdout;
  }
  return fs.readFileSync(path.join(T.root, rel));
}

function rowDLSS19(T) {
  const names = Object.keys(FROZEN);
  want(names.length, 409, "409 frozen files");
  for (const rel of names) want(sha(frozenBytes(T, rel)), FROZEN[rel], rel);
  const shots = [];
  const walk = (d, prefix) => {
    for (const e of fs.readdirSync(d, { withFileTypes: true })) {
      const rel = prefix + e.name;
      if (e.isDirectory()) walk(path.join(d, e.name), rel + "/");
      else shots.push(rel);
    }
  };
  walk(path.join(T.root, "docs/shots"), "docs/shots/");
  shots.sort();
  want(shots.length, 160, "160 screenshots");
  const listing = shots.map((rel) => sha(fs.readFileSync(path.join(T.root, rel))) + "  " + rel).join("\n") + "\n";
  want(sha(Buffer.from(listing)), SHOTS_AGG, "screenshot aggregate");
}

function rowDLSS20(T) {
  const ci = T.rd(".github/workflows/ci.yml");
  ok(ci.includes("node scripts/check-link-health-sessions.mjs"), "plain");
  ok(ci.includes("TZ=America/Los_Angeles node scripts/check-link-health-sessions.mjs"), "tz");
  ok(ci.includes("check-link-health-sessions.mjs --fail-on-main"), "fail-on-main");
  ok(ci.includes("e2eeea8b8ee4ca5a74a4e409b2d42ce8c5186ebd"), "base pin");
  ok(ci.includes("check-link-health-sessions.mjs --post-build"), "post-build");
  ok(ci.includes("LINK_HEALTH_SESSIONS_BIN"), "bin env");
  ok(ci.includes("test result: ok. 301 passed; 0 failed"), "301 passed");
  ok(ci.includes('node "$aged/scripts/check-link-health-sessions.mjs"'), "aged");
}

function rowDLSS21(T) {
  const added = [
    "src/link-health-sessions.js", "scripts/check-link-health-sessions.mjs", "scripts/fake-magneto-api-v1142.mjs",
    "scripts/fixtures/link-health-sessions-bodies/PROVENANCE.tsv",
  ];
  for (const n of FIXTURES) added.push("scripts/fixtures/link-health-sessions-bodies/" + n + ".json");
  const modified = [
    ".github/workflows/ci.yml", "README.md", "package.json", "src-tauri/Cargo.lock", "src-tauri/Cargo.toml",
    "src-tauri/src/lib.rs", "src-tauri/tauri.conf.json", "src/index.html", "src/main.js",
  ];
  for (const rel of added.concat(modified)) {
    const buf = fs.readFileSync(path.join(T.root, rel));
    ok(!buf.includes(0x0d), rel + " CR=0");
    const t = buf.toString("utf8");
    ok(!new RegExp("home" + " muscle", "i").test(t), rel + " legacy-name=0");
  }
  for (const rel of added) {
    const t = fs.readFileSync(path.join(T.root, rel), "utf8");
    ok(!RFC1918.test(t), rel + " RFC1918=0");
    ok(!t.includes(DUMMY) || rel.includes("fake-") || rel.includes("check-link-health-sessions"), rel + " dummy only in scripts");
  }
  const srcDir = path.join(T.root, "src");
  for (const f of fs.readdirSync(srcDir)) {
    if (!f.endsWith(".js") && f !== "index.html") continue;
    ok(!fs.readFileSync(path.join(srcDir, f), "utf8").includes(TOPIC_PREFIX), "src/" + f + " topic");
  }
  ok(!T.rd("src-tauri/src/lib.rs").includes(TOPIC_PREFIX), "rust topic");
}

function countIn(buf, needle) {
  let n = 0;
  const nb = Buffer.from(needle);
  let i = 0;
  while ((i = buf.indexOf(nb, i)) >= 0) { n += 1; i += nb.length; }
  return n;
}

function rowDLSS22(T) {
  if (!POST) return "skip";
  const bin = process.env.LINK_HEALTH_SESSIONS_BIN
    ? path.resolve(process.env.LINK_HEALTH_SESSIONS_BIN)
    : path.join(T.root, "src-tauri/target/debug", process.platform === "win32" ? "magneto-desktop.exe" : "magneto-desktop");
  ok(fs.existsSync(bin), "binary absent");
  const buf = fs.readFileSync(bin);
  ok(countIn(buf, "fetch_sabretooth_link_health_sessions") > 0, "embedded command name");
  ok(countIn(buf, "/telemetry/sabretooth/link-health/sessions") > 0, "embedded path");
  ok(countIn(buf, DUMMY) === 0 && countIn(buf, RUST_TOKEN) === 0, "dummy or test token in the binary");
  return "pass";
}

const FNS = {
  DLSS1: rowDLSS1, DLSS2: rowDLSS2, DLSS3: rowDLSS3, DLSS4: rowDLSS4, DLSS5: rowDLSS5, DLSS6: rowDLSS6, DLSS7: rowDLSS7, DLSS8: rowDLSS8,
  DLSS9: rowDLSS9, DLSS10: rowDLSS10, DLSS11: rowDLSS11, DLSS12: rowDLSS12, DLSS13: rowDLSS13, DLSS14: rowDLSS14, DLSS15: rowDLSS15,
  DLSS16: rowDLSS16, DLSS17: rowDLSS17, DLSS18: rowDLSS18, DLSS19: rowDLSS19, DLSS20: rowDLSS20, DLSS21: rowDLSS21, DLSS22: rowDLSS22,
};

function tally(items) {
  let pass = 0; let fail = 0; let skip = 0;
  const skipped = [];
  for (const it of items) {
    if (it.status === "skip") { skip += 1; skipped.push(it.id); }
    else if (it.status === "pass") pass += 1;
    else fail += 1;
  }
  const denom = pass + fail;
  let line = pass + "/" + denom + " PASS";
  if (skip) line += ", " + skipped.join(",") + " SKIP";
  return { pass, fail, skip, line };
}

function rustSourceKill(id, dir) {
  const lib = fs.readFileSync(path.join(dir, "src-tauri/src/lib.rs"), "utf8");
  if (id === "M27") return lib.includes('LINK_HEALTH_SESSIONS_PATH: &str = "/telemetry/sabretooth/link-health/sessions?x=1"');
  if (id === "M28") return lib.includes("(59..=86400).contains(&window_s)");
  if (id === "M29") return lib.includes("(1..=501).contains(&limit)");
  if (id === "M30") return lib.includes('LinkHealthSessionsOutcome::Status(422) => link_health_sessions_pack(Some(422), None, Some("http_error"), None)');
  if (id === "M32") {
    const gh = lib.slice(lib.indexOf("generate_handler!"), lib.indexOf("]", lib.indexOf("generate_handler!")));
    return !gh.includes("fetch_sabretooth_link_health_sessions");
  }
  return false;
}

function convertIconsRgba(dir) {
  const py = [
    "from pathlib import Path",
    "import os",
    "try:",
    "    from PIL import Image",
    "except Exception:",
    "    raise SystemExit(2)",
    "root = Path(os.environ['DLSS_ICON_ROOT']) / 'src-tauri' / 'icons'",
    "if root.is_dir():",
    "    for p in root.glob('*.png'):",
    "        im = Image.open(p)",
    "        if im.mode != 'RGBA':",
    "            im.convert('RGBA').save(p)",
  ].join("\n");
  const r = spawnSync("python3", ["-c", py], { encoding: "utf8", env: { ...process.env, DLSS_ICON_ROOT: dir } });
  if (r.status !== 0) throw new Error("RGBA icon conversion failed");
}

function countOnce(src, needle, id) {
  let n = 0, i = 0;
  while ((i = src.indexOf(needle, i)) >= 0) { n += 1; i += needle.length; }
  if (n !== 1) throw new Error(id + " anchor count " + n);
}

const KILLERS = {
  M1: ["DLSS1", "DLSS17"], M2: ["DLSS1", "DLSS7"], M3: ["DLSS4"], M4: ["DLSS4"], M5: ["DLSS4"],
  M6: ["DLSS4"], M7: ["DLSS4"], M8: ["DLSS4"], M9: ["DLSS4"], M10: ["DLSS4"], M11: ["DLSS4"], M12: ["DLSS4"],
  M13: ["DLSS5"], M14: ["DLSS5"], M15: ["DLSS5"], M16: ["DLSS7"], M17: ["DLSS7"], M18: ["DLSS8"],
  M19: ["DLSS6"], M20: ["DLSS6"], M21: ["DLSS9"], M22: ["DLSS17"], M23: ["DLSS18"], M24: ["DLSS10"],
  M25: ["DLSS12"], M26: ["DLSS13"], M27: ["DLSS16"], M28: [], M29: [], M30: [], M31: ["DLSS11"], M32: ["DLSS16"],
  M33: ["DLSS13"],
};

async function runMutants(root) {
  const mutants = [
    ["M1", "src/link-health-sessions.js", (s) => s.replace("var SESSIONS_POLL_MS = 30000;", "var SESSIONS_POLL_MS = 5000;")],
    ["M2", "src/link-health-sessions.js", (s) => s.replace("var OPACITY_KEPT = 0.6;", "var OPACITY_KEPT = 1;")],
    ["M3", "src/link-health-sessions.js", (s) => s.replace("if (raw.schema_version !== SCHEMA_VERSION) return schema();", "if (raw.schema_version !== SCHEMA_VERSION && raw.schema_version !== 2) return schema();")],
    ["M4", "src/link-health-sessions.js", (s) => s.replace("if (!exactKeys(raw, TOP_KEYS)) return bad();", "if (!obj(raw)) return bad();")],
    ["M5", "src/link-health-sessions.js", (s) => s.replace('if (raw.source !== SOURCE) return bad();', 'if (raw.source !== SOURCE && raw.source !== "other") return bad();')],
    ["M6", "src/link-health-sessions.js", (s) => s.replace("if (!fin(raw.covered_s) || raw.covered_s < 0 || raw.covered_s > raw.window_s) return bad();", "if (!fin(raw.covered_s) || raw.covered_s < 0) return bad();")],
    ["M7", "src/link-health-sessions.js", (s) => s.replace("if (typeof raw.truncated !== \"boolean\" || raw.truncated !== (raw.total_sessions > raw.limit)) return bad();", "if (typeof raw.truncated !== \"boolean\") return bad();")],
    ["M8", "src/link-health-sessions.js", (s) => s.replace("if (sum.complete !== raw.total_sessions) return bad();", "if (false && sum.complete !== raw.total_sessions) return bad();")],
    ["M9", "src/link-health-sessions.js", (s) => s.replace("if (sum.min_s > sum.median_s || sum.median_s > sum.max_s) return bad();", "if (sum.median_s > sum.max_s) return bad();")],
    ["M10", "src/link-health-sessions.js", (s) => s.replace("if (!intGe1(row.seq) || row.seq !== wantSeq) return null;", "if (!intGe1(row.seq)) return null;")],
    ["M11", "src/link-health-sessions.js", (s) => s.replace('if ((a.link === "up") !== (a.down_for_s === null)) return bad();', 'if (false && (a.link === "up") !== (a.down_for_s === null)) return bad();')],
    ["M12", "src/link-health-sessions.js", (s) => s.replace("if (c.memory_only !== true || c.reset_on_restart !== true) return bad();", "if (c.reset_on_restart !== true) return bad();")],
    ["M13", "src/link-health-sessions.js", (s) => s.replace('if (reason === "token_unset") {\n      return { ok: false, kind: "token", error: env.detailKind === "server_token" ? TOKEN_UNSET_SERVER : TOKEN_UNSET };\n    }', 'if (reason === "token_unset") {\n      return { ok: false, kind: "offline", error: E_UNREACH };\n    }')],
    ["M14", "src/link-health-sessions.js", (s) => s.replace('if (reason === "unauthorized") return { ok: false, kind: "unauthorized", error: UNAUTH };', 'if (reason === "unauthorized") return { ok: false, kind: "offline", error: E_UNREACH };')],
    ["M15", "src/link-health-sessions.js", (s) => s.replace('if (reason === "invalid_query" || reason === "invalid_window" || reason === "invalid_limit") {\n      return { ok: false, kind: "invalid_query", error: E_422 };\n    }', 'if (reason === "invalid_query" || reason === "invalid_window" || reason === "invalid_limit") {\n      return { ok: false, kind: "offline", error: E_UNREACH };\n    }')],
    ["M16", "src/link-health-sessions.js", (s) => s.replace("if (p.data !== null) {\n        return { data: p.data, error: err, kind: kind, seen: true, windowS: p.windowS, limit: p.limit, kept: true };\n      }", "if (false && p.data !== null) {\n        return { data: p.data, error: err, kind: kind, seen: true, windowS: p.windowS, limit: p.limit, kept: true };\n      }")],
    ["M17", "src/link-health-sessions.js", (s) => s.replace("return { data: input.data, error: null, kind: null, seen: true, windowS: p.windowS, limit: p.limit, kept: false };", "return { data: input.data, error: null, kind: null, seen: true, windowS: p.windowS, limit: p.limit, kept: true };")],
    ["M18", "src/link-health-sessions.js", (s) => s.replace('(d.summary.last_s === null ? DASH : fmtDur(d.summary.last_s))', '(d.summary.last_s === null ? "" : fmtDur(d.summary.last_s))').replace('(d.summary.min_s === null ? DASH : fmtDur(d.summary.min_s))', '(d.summary.min_s === null ? "" : fmtDur(d.summary.min_s))').replace('(d.summary.median_s === null ? DASH : fmtDur(d.summary.median_s))', '(d.summary.median_s === null ? "" : fmtDur(d.summary.median_s))').replace('(d.summary.max_s === null ? DASH : fmtDur(d.summary.max_s))', '(d.summary.max_s === null ? "" : fmtDur(d.summary.max_s))')],
    ["M19", "src/link-health-sessions.js", (s) => s.replace('if (d.truncated) text += SEP + "showing " + d.returned + " of " + d.total_sessions;', "")],
    ["M20", "src/link-health-sessions.js", (s) => s.replace('if (d.open_session !== null) text += SEP + "open " + fmtSessDur(d.open_session.elapsed_s);', "")],
    ["M21", "src/link-health-sessions.js", (s) => s.replace('tr.appendChild(el(doc, "td", "", String(row.seq)));', 'var td = el(doc, "td", ""); td.innerHTML = String(row.seq); tr.appendChild(td);')],
    ["M22", "src/link-health-sessions.js", (s) => s.replace("if (id !== seq || stopped) return;", "if (stopped) return;")],
    ["M23", "src/link-health-sessions.js", (s) => s.replace("if (stopped || hidden()) return;\n      var id = ++seq;", "if (stopped) return;\n      var id = ++seq;").replace("if (stopped || hidden()) return;\n      timer = setT", "if (stopped) return;\n      timer = setT").replace("if (stopped || hidden()) return;\n        await poll();", "if (stopped) return;\n        await poll();").replace("if (hidden()) return;\n        await kick();", "await kick();")],
    ["M24", "src/index.html", (s) => s.replace('<details id="sabretooth-link-sessions" data-link-health-sessions="1">', '<details id="sabretooth-link-sessions" data-link-health-sessions="1" open>')],
    ["M25", "src/index.html", (s) => s.replace('<details id="sabretooth-link-sessions" data-link-health-sessions="1">', '<details id="sabretooth-link-sessions" data-link-health-sessions="1" style="margin:0">')],
    ["M26", "src/main.js", (s) => s.replace('invoke("fetch_sabretooth_link_health_sessions"', 'invoke("fetch_sabretooth_link_health_transitions"')],
    ["M27", "src-tauri/src/lib.rs", (s) => s.replace('const LINK_HEALTH_SESSIONS_PATH: &str = "/telemetry/sabretooth/link-health/sessions";', 'const LINK_HEALTH_SESSIONS_PATH: &str = "/telemetry/sabretooth/link-health/sessions?x=1";')],
    ["M28", "src-tauri/src/lib.rs", (s) => s.replace("fn link_health_sessions_window_ok(window_s: i64) -> bool { (60..=86400).contains(&window_s) }", "fn link_health_sessions_window_ok(window_s: i64) -> bool { (59..=86400).contains(&window_s) }")],
    ["M29", "src-tauri/src/lib.rs", (s) => s.replace("fn link_health_sessions_limit_ok(limit: i64) -> bool { (1..=500).contains(&limit) }", "fn link_health_sessions_limit_ok(limit: i64) -> bool { (1..=501).contains(&limit) }")],
    ["M30", "src-tauri/src/lib.rs", (s) => s.replace('LinkHealthSessionsOutcome::Status(422) => link_health_sessions_pack(Some(422), None, Some("invalid_query"), None),', 'LinkHealthSessionsOutcome::Status(422) => link_health_sessions_pack(Some(422), None, Some("http_error"), None),')],
    ["M31", "src/index.html", (s) => {
      const block = SLOT_LINES[2] + "\n" + SLOT_LINES[3] + "\n";
      if (!s.includes(block)) return s;
      let next = s.replace(block, "");
      next = next.replace("      <!-- v1.121: read-only Sabretooth link-health transitions. Own 30 s chain. Query presets only. -->\n", block + "      <!-- v1.121: read-only Sabretooth link-health transitions. Own 30 s chain. Query presets only. -->\n");
      return next;
    }],
    ["M32", "src-tauri/src/lib.rs", (s) => s.replace("            fetch_loadshed_dryrun_active,\n            fetch_sabretooth_link_health_sessions\n", "            fetch_loadshed_dryrun_active\n")],
    ["M33", "src/main.js", (s) => s.replace("{ windowS: 86400, limit: 200 }", "{ window_s: 86400, limit: 200 }")],
  ];
  let killed = 0;
  for (const [id, rel, mut] of mutants) {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "dlss-" + id + "-"));
    const copy = (from, to) => {
      fs.mkdirSync(to, { recursive: true });
      for (const e of fs.readdirSync(from, { withFileTypes: true })) {
        if (e.name === "node_modules" || e.name === "target" || e.name === ".git") continue;
        const a = path.join(from, e.name), b = path.join(to, e.name);
        if (e.isDirectory()) copy(a, b);
        else fs.copyFileSync(a, b);
      }
    };
    copy(root, dir);
    const src = fs.readFileSync(path.join(dir, rel), "utf8");
    if (["M27", "M28", "M29", "M30", "M32"].includes(id)) {
      const anchors = {
        M27: 'const LINK_HEALTH_SESSIONS_PATH: &str = "/telemetry/sabretooth/link-health/sessions";',
        M28: "fn link_health_sessions_window_ok(window_s: i64) -> bool { (60..=86400).contains(&window_s) }",
        M29: "fn link_health_sessions_limit_ok(limit: i64) -> bool { (1..=500).contains(&limit) }",
        M30: 'LinkHealthSessionsOutcome::Status(422) => link_health_sessions_pack(Some(422), None, Some("invalid_query"), None)',
        M32: "            fetch_sabretooth_link_health_sessions\n",
      };
      countOnce(src, anchors[id], id);
    }
    const next = mut(src);
    if (next === src) {
      console.log(id + " SURVIVED mutation did not apply");
      fs.rmSync(dir, { recursive: true, force: true });
      continue;
    }
    fs.writeFileSync(path.join(dir, rel), next);
    const killers = KILLERS[id] || [];
    let namedFail = false;
    if (killers.length) {
      const named = spawnSync(process.execPath, [path.join(root, "scripts/check-link-health-sessions.mjs"), "--root=" + dir, "--only=" + killers.join(",")], { encoding: "utf8", env: { ...process.env, TZ: "America/Los_Angeles" } });
      namedFail = named.status !== 0;
      if (id === "M31") {
        const others = spawnSync(process.execPath, [path.join(root, "scripts/check-link-health-sessions.mjs"), "--root=" + dir, "--only=DLSS10,DLSS12"], { encoding: "utf8" });
        console.log(id + " DLSS11 fail=" + namedFail + " otherRowsExit=" + others.status);
      }
    }
    const r = spawnSync(process.execPath, [path.join(root, "scripts/check-link-health-sessions.mjs"), "--root=" + dir], { encoding: "utf8", env: { ...process.env, TZ: "America/Los_Angeles" } });
    let dead = false;
    if (["M27", "M28", "M29", "M30", "M32"].includes(id)) {
      convertIconsRgba(dir);
      const cargoTarget = path.join(os.tmpdir(), "dlss-mutant-target");
      const cargo = spawnSync("cargo", ["test", "--locked", "link_health_sessions_tests", "--", "--test-threads=1"], {
        cwd: path.join(dir, "src-tauri"),
        encoding: "utf8",
        timeout: 900000,
        maxBuffer: 32 << 20,
        env: { ...process.env, CARGO_TARGET_DIR: cargoTarget },
      });
      const cargoOut = String(cargo.stdout || "") + String(cargo.stderr || "");
      const iconPanic = /is not RGBA|panicked at|could not compile/i.test(cargoOut) && !/FAILED/.test(cargoOut);
      const cargoKilled = cargo.status !== 0 && /FAILED/.test(cargoOut) && !/is not RGBA/.test(cargoOut) && !iconPanic;
      console.log(id + " checkExit=" + r.status + " cargoStatus=" + cargo.status + " cargoFailed=" + cargoKilled);
      dead = cargoKilled && rustSourceKill(id, dir) && (id === "M27" || id === "M32" ? namedFail : true);
    } else {
      dead = namedFail;
    }
    if (dead) { killed += 1; console.log(id + " KILLED"); }
    else console.log(id + " SURVIVED");
    fs.rmSync(dir, { recursive: true, force: true });
  }
  // Duplicate render (Slot A + Slot D) must be killed by DLSS11.
  {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "dlss-DUP-"));
    const copy = (from, to) => {
      fs.mkdirSync(to, { recursive: true });
      for (const e of fs.readdirSync(from, { withFileTypes: true })) {
        if (e.name === "node_modules" || e.name === "target" || e.name === ".git") continue;
        const a = path.join(from, e.name), b = path.join(to, e.name);
        if (e.isDirectory()) copy(a, b);
        else fs.copyFileSync(a, b);
      }
    };
    copy(root, dir);
    const htmlPath = path.join(dir, "src/index.html");
    let html = fs.readFileSync(htmlPath, "utf8");
    const dup = SLOT_LINES[3] + "\n";
    html = html.replace("      </section>\n\n      </div>\n      </details>\n      <details class=\"mg-group\" aria-label=\"Sentinel\" open>", "      </section>\n\n" + dup + "      </div>\n      </details>\n      <details class=\"mg-group\" aria-label=\"Sentinel\" open>");
    fs.writeFileSync(htmlPath, html);
    const named = spawnSync(process.execPath, [path.join(root, "scripts/check-link-health-sessions.mjs"), "--root=" + dir, "--only=DLSS11"], { encoding: "utf8" });
    console.log("DUP DLSS11 fail=" + (named.status !== 0));
    fs.rmSync(dir, { recursive: true, force: true });
    if (named.status === 0) {
      console.log("DUP SURVIVED");
      return false;
    }
    console.log("DUP KILLED by DLSS11");
  }
  console.log("mutants: " + killed + "/33 killed");
  return killed === 33;
}

if (FAIL_ON_MAIN && !ROOT_ARG) { console.log("FAIL-ON-MAIN STOP --fail-on-main requires --root=<absolute pre-slice tree>"); process.exit(1); }
if (ROOT_ARG && (!path.isAbsolute(ROOT_ARG) || !fs.existsSync(path.join(ROOT_ARG, "package.json")))) { console.log("ROOT-LOAD STOP --root must be an absolute tree with package.json"); process.exit(1); }
const root = ROOT_ARG ? path.resolve(ROOT_ARG) : REPO;
stopIfAncestorEnv(root);
if (MUTANTS) {
  const okm = await runMutants(root);
  process.exit(okm ? 0 : 1);
}
const ids = FAIL_ON_MAIN ? FAIL_ON_MAIN_ROWS : ONLY.length ? ONLY : ROWS;
console.log("node=" + process.version);
const items = [];
for (const id of ids) {
  try {
    const status = await FNS[id](tree(root));
    if (status === "skip") { console.log(id + " SKIP"); items.push({ id, status: "skip" }); }
    else { console.log(id + " PASS"); items.push({ id, status: "pass" }); }
  } catch (e) {
    const msg = ((e && e.message) ? e.message.split("\n")[0] : String(e)).split(DUMMY).join("[dummy]");
    console.log(id + " FAIL " + msg);
    items.push({ id, status: "fail" });
  }
}
const sum = tally(items);
console.log(FAIL_ON_MAIN ? "check-link-health-sessions --fail-on-main: " + sum.line : sum.line);
process.exit(sum.fail ? 1 : 0);
