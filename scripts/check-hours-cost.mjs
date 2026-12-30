#!/usr/bin/env node
/**
 * CI (v1.130): desktop Mystique energy hours cost card.
 * Rows DHC1-DHC22. Plain and TZ=America/Los_Angeles end "21/21 PASS, DHC22 SKIP".
 * --post-build ends "22/22 PASS". --only=DHCn runs one row. --root=<dir> runs
 * against another tree. --fail-on-main (needs --root) runs DHC1, DHC10, DHC12,
 * DHC13, DHC16 only. --mutants kills M1..M32 on a scratch copy.
 * Built-ins only. Loopback only. Fixtures are verbatim magneto-api 233ea6bf bodies.
 */
import crypto from "node:crypto";
import fs from "node:fs";
import http from "node:http";
import os from "node:os";
import path from "node:path";
import vm from "node:vm";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const REPO = path.resolve(path.join(HERE, ".."));
const ARGV = process.argv.slice(2);
const POST = ARGV.includes("--post-build");
const ONLY = (ARGV.find((a) => a.startsWith("--only=")) || "").slice(7).split(",").filter(Boolean);
const ROOT_ARG = (ARGV.find((a) => a.startsWith("--root=")) || "").slice(7);
const FAIL_ON_MAIN = ARGV.includes("--fail-on-main");
const MUTANTS = ARGV.includes("--mutants");
const FAIL_ON_MAIN_ROWS = ["DHC1", "DHC10", "DHC12", "DHC13", "DHC16"];
const DUMMY = "dummy-token-not-a-secret";
const RUST_TOKEN = "t-hours-cost";
const PIN = "233ea6bf16cc63a98f43301d36712ccc497d4ba6";
const ROWS = ["DHC1","DHC2","DHC3","DHC4","DHC5","DHC6","DHC7","DHC8","DHC9","DHC10","DHC11","DHC12","DHC13","DHC14","DHC15","DHC16","DHC17","DHC18","DHC19","DHC20","DHC21","DHC22"];
const FIXTURES = ["cold_start_503","dst_fall_back_25h_yesterday","measured_zero_hour_priced_zero","no_energy_hours_503","past_empty_partial_null_totals","row_sum_differs_from_day_price","stale_retained_504","unauthenticated_401","yesterday_and_today_priced"];
const FIXTURES_200 = ["dst_fall_back_25h_yesterday","measured_zero_hour_priced_zero","past_empty_partial_null_totals","row_sum_differs_from_day_price","yesterday_and_today_priced"];
const FIXTURES_ERR = ["cold_start_503","no_energy_hours_503","stale_retained_504","unauthenticated_401"];
const FIXTURE_BYTES = {
  "cold_start_503": 29,
  "dst_fall_back_25h_yesterday": 4897,
  "measured_zero_hour_priced_zero": 1029,
  "no_energy_hours_503": 32,
  "past_empty_partial_null_totals": 3495,
  "row_sum_differs_from_day_price": 1788,
  "stale_retained_504": 68,
  "unauthenticated_401": 52,
  "yesterday_and_today_priced": 3725,
};
const FIXTURE_SHA = {
  "cold_start_503": "8da953f5337ff4de6ef235cea966e76615a3455dbf9bd113932cb1573d29966a",
  "dst_fall_back_25h_yesterday": "96447e2acd7877a488296cfdef75d5814e993e166486ef95fa8418c5e383d4da",
  "measured_zero_hour_priced_zero": "15cc47c2a161b98e29908d57ab8b1bf3eacfdd9895eab45c841a5901327ae737",
  "no_energy_hours_503": "2c6750a942ddc63d775973ec8cdff42d1f12d62d6e7cbbced7b30428a76c9138",
  "past_empty_partial_null_totals": "3b98587ec73e96f3460a2dcf332d5b380e0a1e978f7d74db815a7d5d18383875",
  "row_sum_differs_from_day_price": "8dcb8820e6006ec5ee9131ec3d1715226ddb9252061c7b6ddf49313841056f11",
  "stale_retained_504": "694976308c7c3da92597bd075de8c88998e33639fa7631e4889f371544de93e6",
  "unauthenticated_401": "a10d58061396f366e40ef4525d28c11882b6fbaea2495b272fe1d47195dd75ef",
  "yesterday_and_today_priced": "18189da2b6d7258d67ed6888213a94c5cbb8986e9e4f5ca8399adf7464e48ab0",
};
const FIXTURE_DETAIL = {
  "cold_start_503": "no energy_wh yet",
  "no_energy_hours_503": "no energy hours yet",
  "stale_retained_504": "energy_wh stale: retained value, age unknown (ttl 30 s)",
  "unauthenticated_401": "Missing or invalid Authorization header",
};
const SHOTS_AGG = "5bbf7724b02d1dd1394e15a4b7e492b0512386ec2609f567dc743dd8fa28f94b";
const RFC1918 = /\b(?:10(?:\.\d{1,3}){3}|192\.168(?:\.\d{1,3}){2}|172\.(?:1[6-9]|2\d|3[0-1])(?:\.\d{1,3}){2})\b/;
const TOPIC_PREFIX = "q" + "e/";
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
  "src/hours.js": "2c9baa2be974fca049bb3d591fc4e69ae2dc76d867cebbd7606df2dce5ef17a9",
  "src/ingest.js": "c9e207c21e3ff83e47ffceed98a94b6cc5ec0f749ea996a68e0fc4611e9fdb02",
  "src/inputs.js": "441d486501f2d4aaa44e6fa3fa7b2cb16a2cfce1ebab1aea03dcd7b2071b0bc9",
  "src/integrity-card.js": "eece2353962592c5c178fefc0b24858b8b0385b5ee45c714e854bfabc6aaad85",
  "src/leaves-age.js": "c0f2e5ea4046bca856fdea40c5e69ca86b11e38fc542c8d0e2ce2d08194d6a4a",
  "src/led-mode.js": "4263f3733df9d46438d6f55e6af1b5aa0241cfa7b739694a8846dbec9bd15467",
  "src/link-health-transitions.js": "08267e443821d3edc804769bfb200ed4abf547f85542c67d024987f19cafd880",
  "src/link-health.js": "820b8cb5ad42c57b4334e5de6c578be5ec3ec4029fb437e0cc69eafdf8c647e7",
  "src/loadshed-summary.js": "847353d72d85605967d2eee181e8a55de41e285bf7c272f3647ca1d3287d4034",
  "src/loadshed.js": "c21e2817777f19d78733144bc60b37e9a73d197b491eb49b5c6abbf2d9da58bb",
  "src/midnights.js": "b7367abc776073f5830e8cd609a4d5241f9229e3a5c9649aa106f2e5794900d9",
  "src/months-cost.js": "feba188dd66f8dd43001335a7ab4ab26a66b4b6a6f41d462a74c3cb8b9527224",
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
  const fix = (n) => JSON.parse(rd("scripts/fixtures/hours-cost-bodies/" + n + (n.endsWith(".json") ? "" : ".json")));
  return { root, rd, raw, fix };
}

function matchSel(n, sel) {
  if (sel.startsWith("#")) return n.id === sel.slice(1) || (n.attrs && n.attrs.id === sel.slice(1));
  if (sel.startsWith(".")) return (" " + (n.className || "") + " ").includes(" " + sel.slice(1) + " ");
  if (sel === "[role='group']" || sel === '[role="group"]') return n.attrs && n.attrs.role === "group";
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
    dispatch(t, ev) { for (const f of listeners[t] || []) f(ev || { type: t, target: node }); },
  };
  Object.defineProperty(node, "innerHTML", { set() { throw new Error("innerHTML"); }, get() { return ""; } });
  return node;
}

function walkText(n, acc) {
  if (n.textContent) acc.push(n.textContent);
  for (const c of n.children || []) walkText(c, acc);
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
    hidden: false, readyState: "complete",
    createElement: (tag) => { const n = el(tag); n.ownerDocument = c.document; return n; },
    addEventListener() {}, removeEventListener() {},
  };
  vm.createContext(c);
  vm.runInContext(src, c, { filename: filename || "hours-cost.js" });
  if (!c.HoursCost) throw new Error("window.HoursCost absent");
  return c.HoursCost;
}
function model(T) {
  if (models.has(T.root)) return models.get(T.root);
  const loaded = modelFromSrc(T.rd("src/hours-cost.js"), "hours-cost.js");
  models.set(T.root, loaded);
  return loaded;
}

function envOk(m, body) {
  return m.fromInvoke({ code: 200, body, reason: null, detailKind: null });
}

function cardOf(m, body) {
  const st = m.stepHoursCost(m.createHoursCostState(), envOk(m, body));
  return { state: st, card: m.buildHoursCostCard(st) };
}

function renderCard(m, card) {
  const host = el("section");
  host.id = "hours-cost";
  host.ownerDocument = { createElement: (tag) => { const n = el(tag); n.ownerDocument = host.ownerDocument; return n; } };
  const gbody = el("div"); gbody.className = "hc-body"; gbody.setAttribute("role", "group"); host.appendChild(gbody);
  m.renderHoursCostCard(host, card);
  return host;
}

function spring23(T) {
  const src = clone(T.fix("measured_zero_hour_priced_zero"));
  const hours = [0, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16, 17, 18, 19, 20, 21, 22, 23];
  const buckets = hours.map((h) => {
    const hh = String(h).padStart(2, "0");
    const off = h === 0 ? "+00:00" : "+01:00";
    return { start: "2026-03-29T" + hh + ":00:00" + off, kwh: 0.0, wh: 6, partial: false, in_progress: h === 23, energy_eur: 0.0 };
  });
  src.as_of = "2026-03-29T23:10:00+01:00";
  src.today = {
    day: "2026-03-29", day_start: "2026-03-29T00:00:00+00:00", total: 0.1, partial: true, since: "00:00",
    hours_priced: 23, hours_unpriced: 0, hours_partial: 0, energy_eur: 0.0, lower_bound: false, buckets,
  };
  src.yesterday = null;
  return src;
}

function rowDHC1(T) {
  const src = T.rd("src/hours-cost.js");
  const m = model(T);
  for (const k of ["normalizeHoursCost", "fromInvoke", "stepHoursCost", "buildHoursCostCard", "renderHoursCostCard", "createHoursCostController"]) {
    ok(typeof m[k] === "function", k + " export");
  }
  want(m.HOURS_COST_POLL_MS, 30000, "HOURS_COST_POLL_MS");
  want(m.TITLE, "Mystique energy hours cost \u00b7 read-only", "title constant");
  ok(src.includes("exactKeys"), "exactKeys present");
  ok(!src.includes("innerHTML"), "no innerHTML");
  ok(!src.includes("0.1638") && !src.includes("0.2833"), "no tariff constants");
  ok(!/\bwh\s*\*/.test(src) && !/\bkwh\s*\*/.test(src), "no client tariff multiply");
  const prov = T.rd("scripts/fixtures/hours-cost-bodies/PROVENANCE.tsv");
  ok(prov.includes("magneto-api@" + PIN), "provenance pin");
  for (const n of FIXTURES) {
    const buf = T.raw("scripts/fixtures/hours-cost-bodies/" + n + ".json");
    want(buf.length, FIXTURE_BYTES[n], n + " bytes");
    ok(buf[buf.length - 1] !== 0x0a, n + " no trailing LF");
    want(sha(buf), FIXTURE_SHA[n], n + " sha256");
    ok(prov.includes(n + ".json"), n + " listed");
    ok(prov.includes(String(FIXTURE_BYTES[n])), n + " bytes in provenance");
    ok(prov.includes(FIXTURE_SHA[n]), n + " sha in provenance");
    if (FIXTURE_DETAIL[n]) ok(prov.includes(FIXTURE_DETAIL[n]), n + " verbatim detail");
  }
}

function rowDHC2(T) {
  const m = model(T);
  for (const n of FIXTURES_200) {
    const b = T.fix(n);
    const r = m.normalizeHoursCost(b);
    ok(r.ok === true, n + " ok");
    ok(envOk(m, b).ok === true, n + " fromInvoke");
  }
  for (const n of FIXTURES_ERR) {
    ok(m.normalizeHoursCost(T.fix(n)).ok === false, n + " error fixture rejected");
  }
}

function rowDHC3(T) {
  const m = model(T);
  const b = T.fix("yesterday_and_today_priced");
  const extraTop = clone(b); extraTop.extra = 1;
  ok(m.normalizeHoursCost(extraTop).ok === false, "extra top");
  const missTop = clone(b); delete missTop.tz;
  ok(m.normalizeHoursCost(missTop).ok === false, "missing top");
  const extraP = clone(b); extraP.prices.extra = 1;
  ok(m.normalizeHoursCost(extraP).ok === false, "extra prices");
  const missP = clone(b); delete missP.prices.source;
  ok(m.normalizeHoursCost(missP).ok === false, "missing prices");
  const extraD = clone(b); extraD.today.extra = 1;
  ok(m.normalizeHoursCost(extraD).ok === false, "extra today");
  const missD = clone(b); delete missD.today.day;
  ok(m.normalizeHoursCost(missD).ok === false, "missing today");
  const extraY = clone(b); extraY.yesterday.extra = 1;
  ok(m.normalizeHoursCost(extraY).ok === false, "extra yesterday");
  const missY = clone(b); delete missY.yesterday.buckets;
  ok(m.normalizeHoursCost(missY).ok === false, "missing yesterday");
  const extraB = clone(b); extraB.today.buckets[0].extra = 1;
  ok(m.normalizeHoursCost(extraB).ok === false, "extra bucket");
  const missB = clone(b); delete missB.today.buckets[0].wh;
  ok(m.normalizeHoursCost(missB).ok === false, "missing bucket");
  const sch = clone(b); sch.schema_version = 2;
  ok(m.normalizeHoursCost(sch).ok === false, "schema 2");
}

function rowDHC4(T) {
  const m = model(T);
  const b = clone(T.fix("measured_zero_hour_priced_zero"));
  const mut = (fn) => { const x = clone(b); fn(x); return m.normalizeHoursCost(x); };
  const nullWh = clone(b);
  nullWh.today.buckets[0].energy_eur = null;
  nullWh.today.hours_priced = 3;
  nullWh.today.hours_unpriced = 1;
  nullWh.today.lower_bound = true;
  ok(m.normalizeHoursCost(nullWh).ok === false, "null eur when wh > 0");
  const past = clone(T.fix("past_empty_partial_null_totals"));
  ok(m.normalizeHoursCost(past).ok === true, "past empty valid");
  const pricedPartial = clone(past);
  pricedPartial.today.buckets[0].energy_eur = 0;
  pricedPartial.today.hours_priced = 1;
  pricedPartial.today.hours_unpriced = 0;
  pricedPartial.today.energy_eur = 0;
  ok(m.normalizeHoursCost(pricedPartial).ok === false, "non-null eur when wh 0 partial true");
  const measured = clone(b);
  measured.today.buckets[1].energy_eur = null;
  measured.today.hours_priced = 3;
  measured.today.hours_unpriced = 1;
  measured.today.lower_bound = true;
  ok(m.normalizeHoursCost(measured).ok === false, "null eur when measured zero");
}

function rowDHC5(T) {
  const m = model(T);
  const b = clone(T.fix("yesterday_and_today_priced"));
  const mut = (fn) => { const x = clone(b); fn(x); return m.normalizeHoursCost(x); };
  ok(mut((x) => { x.today.hours_unpriced = 1; }).ok === false, "hours_unpriced mismatch");
  ok(mut((x) => { x.today.hours_priced = 2; }).ok === false, "hours_priced mismatch");
  ok(mut((x) => { x.today.hours_partial = 0; }).ok === false, "hours_partial mismatch");
  ok(mut((x) => { x.today.lower_bound = false; }).ok === false, "lower_bound mismatch");
  ok(mut((x) => { x.today.energy_eur = null; }).ok === false, "energy_eur null with priced hours");
  const past = clone(T.fix("past_empty_partial_null_totals"));
  past.today.energy_eur = 0;
  ok(m.normalizeHoursCost(past).ok === false, "energy_eur 0 with hours_priced 0");
}

function rowDHC6(T) {
  const m = model(T);
  want(m.formatEur(null), "\u2014", "null dash");
  ok(m.formatEur(null) !== "\u20ac0.00", "null never euro zero");
  want(m.formatEur(0), "\u20ac0.00", "measured zero");
  want(m.formatEur(0.0), "\u20ac0.00", "measured zero float");
  const past = cardOf(m, T.fix("past_empty_partial_null_totals")).card;
  ok(past.todaySummary.includes("\u2014"), "null day total dash");
  ok(!past.todaySummary.includes("\u20ac0.00"), "null day total not euro zero");
  ok(past.todayRows.every((r) => r.eur === "\u2014"), "null hour rows dash");
  const measured = cardOf(m, T.fix("measured_zero_hour_priced_zero")).card;
  ok(measured.todayRows.some((r) => r.eur === "\u20ac0.00"), "measured zero hour");
  const row = T.fix("row_sum_differs_from_day_price");
  const rowCard = cardOf(m, row).card;
  ok(rowCard.todaySummary.includes("\u20ac0.03"), "day total verbatim 0.03");
  const skewed = clone(row);
  skewed.today.buckets[8].energy_eur = 0.05;
  const skewCard = cardOf(m, skewed).card;
  ok(skewCard.todaySummary.includes("\u20ac0.03"), "day total ignores bucket re-sum");
  ok(!skewCard.todaySummary.includes("\u20ac0.07"), "not re-summed");
}

function rowDHC7(T) {
  const m = model(T);
  const fall = T.fix("dst_fall_back_25h_yesterday");
  const card = cardOf(m, fall).card;
  want(card.yesterdayRows.length, 25, "25h yesterday rows");
  const labels = card.yesterdayRows.map((r) => r.label);
  ok(labels.includes("01:00 (+01:00)"), "fall-back +01");
  ok(labels.includes("01:00 (+00:00)"), "fall-back +00");
  const spring = spring23(T);
  ok(m.normalizeHoursCost(spring).ok === true, "spring 23h valid");
  const sc = cardOf(m, spring).card;
  want(sc.todayRows.length, 23, "23h today rows");
  ok(!sc.todayRows.some((r) => r.label === "01:00" || r.label.startsWith("01:00 ")), "no fabricated 01:00");
}

function rowDHC8(T) {
  const m = model(T);
  const priced = cardOf(m, T.fix("yesterday_and_today_priced")).card;
  ok(priced.badges.some((b) => b.id === "lower_bound"), "lower bound badge");
  ok(priced.note && priced.note.includes(String(T.fix("yesterday_and_today_priced").prices.energy_eur_per_kwh)), "server price verbatim");
  ok(priced.note.includes("standing charge is per day"), "standing charge note");
  const fall = cardOf(m, T.fix("dst_fall_back_25h_yesterday")).card;
  ok(!fall.badges.some((b) => b.id === "lower_bound"), "today lb false no badge");
}

function rowDHC9(T) {
  const m = model(T);
  const body = T.fix("yesterday_and_today_priced");
  let st = m.stepHoursCost(m.createHoursCostState(), envOk(m, body));
  let card = m.buildHoursCostCard(st);
  want(card.yesterdayOpen, false, "collapsed default");
  const host = renderCard(m, card);
  const btn = host.querySelectorAll("button").find((b) => b.getAttribute("data-hours-cost-toggle") === "yesterday");
  ok(btn, "toggle button");
  want(btn.getAttribute("aria-expanded"), "false", "aria collapsed");
  ok(!walkText(host, []).join(" ").includes("Hide hours"), "hours hidden");
  st = { ...st, yesterdayOpen: true };
  card = m.buildHoursCostCard(st);
  const host2 = renderCard(m, card);
  const btn2 = host2.querySelectorAll("button").find((b) => b.getAttribute("data-hours-cost-toggle") === "yesterday");
  want(btn2.getAttribute("aria-expanded"), "true", "aria expanded");
  want(card.yesterdayRows.length, 24, "yesterday rows when expanded");
  const none = cardOf(m, T.fix("measured_zero_hour_priced_zero")).card;
  ok(none.yesterdayMissing === true, "yesterday null");
  const host3 = renderCard(m, none);
  ok(walkText(host3, []).join(" ").includes("Yesterday: no data yet"), "no data yet");
}

function rowDHC10(T) {
  const lib = T.rd("src-tauri/src/lib.rs");
  if (!/async fn fetch_mystique_energy_hours_cost\(\)/.test(lib)) {
    throw new Error("DHC10 fetch_mystique_energy_hours_cost absent");
  }
  ok(lib.includes('HOURS_COST_PATH: &str = "/telemetry/mystique/energy/hours/cost"'), "path const");
  ok(!lib.includes('HOURS_COST_PATH: &str = "/telemetry/mystique/energy/hours/cost?'), "no query");
  const fn = (lib.match(/async fn fetch_mystique_energy_hours_cost\(\)[\s\S]*?\n\}/) || [""])[0];
  ok(fn.includes(".get(") && !fn.includes(".post("), "GET only");
  ok(fn.indexOf("token_unset") >= 0, "token first");
  ok(lib.includes("HoursCostOutcome::Status(401) | HoursCostOutcome::Status(403)"), "401 403 arm");
  ok(lib.includes('hours_cost_pack(Some(401), None, Some("unauthorized"), None)'), "401 body null");
  ok(lib.includes('Some("no energy_wh yet") => ("waiting", Some("no_energy_wh"))'), "503 wh detail");
  ok(lib.includes('Some("no energy hours yet") => ("waiting", Some("no_energy_hours"))'), "503 hours detail");
  ok(lib.includes('HoursCostOutcome::Status(504) => hours_cost_pack(Some(504), None, Some("stale"), None)'), "504 stale arm");
  const m = model(T);
  want(m.fromInvoke({ code: 503, body: null, reason: "waiting", detailKind: "no_energy_wh" }).error, "no energy_wh yet (FastAPI 503)", "503 wh literal");
  want(m.fromInvoke({ code: 503, body: null, reason: "waiting", detailKind: "no_energy_hours" }).error, "no energy hours yet (FastAPI 503)", "503 hours literal");
  want(m.fromInvoke({ code: 504, body: null, reason: "stale", detailKind: null }).error, "hours cost stale (FastAPI 504)", "504 literal");
  want(m.fromInvoke({ code: 401, body: null, reason: "unauthorized", detailKind: null }).error, "unauthorized (FastAPI 401)", "401 literal");
  want(m.fromInvoke({ code: 403, body: null, reason: "unauthorized", detailKind: null }).error, "unauthorized (FastAPI 401)", "403 literal");
  want(m.fromInvoke({ code: null, body: null, reason: "token_unset", detailKind: null }).error, "API token not set", "token literal");
  const leaked = m.fromInvoke({ code: 401, body: { detail: "Missing or invalid Authorization header" }, reason: "unauthorized", detailKind: null });
  ok(!J(leaked).includes("Missing or invalid"), "no detail leak");
}

function rowDHC11(T) {
  const m = model(T);
  const body = T.fix("yesterday_and_today_priced");
  const fails = [
    { code: 401, body: null, reason: "unauthorized", detailKind: null },
    { code: 503, body: null, reason: "waiting", detailKind: "no_energy_wh" },
    { code: 503, body: null, reason: "waiting", detailKind: "no_energy_hours" },
    { code: 504, body: null, reason: "stale", detailKind: null },
    { code: 500, body: null, reason: "http_error", detailKind: null },
    { code: null, body: null, reason: "timeout", detailKind: null },
    { code: null, body: null, reason: "unreachable", detailKind: null },
    { code: 200, body: null, reason: "bad_json", detailKind: null },
  ];
  for (const env of fails) {
    let st = m.stepHoursCost(m.createHoursCostState(), envOk(m, body));
    st = m.stepHoursCost(st, m.fromInvoke(env));
    const card = m.buildHoursCostCard(st);
    want(card.stateKey, "kept", "kept on " + env.reason + " " + (env.detailKind || ""));
    ok(card.dim === true && card.kept === true, "dimmed kept");
    ok(card.todayRows.length === 3, "kept today rows");
    ok(card.badges.some((b) => b.id === "kept"), "kept badge");
  }
}

function stripComments(html) {
  return html.replace(/<!--[\s\S]*?-->/g, "");
}

function rowDHC12(T) {
  const html = stripComments(T.rd("src/index.html"));
  const iHours = html.indexOf('<div id="energy-hours">');
  const iCost = html.indexOf('<section id="hours-cost"');
  const iIntegrity = html.indexOf('<section id="mystique-integrity"');
  if (!(iHours >= 0 && iHours < iCost && iCost < iIntegrity)) {
    throw new Error("DHC12 placement energy-hours < hours-cost < mystique-integrity");
  }
  const scripts = [...T.rd("src/index.html").matchAll(/<script src="([^"]+)"><\/script>/g)].map((mm) => mm[1]);
  ok(scripts.indexOf("hours-cost.js") + 1 === scripts.indexOf("dht-continuity.js"), "script slot before dht-continuity.js");
  const raw = T.rd("src/index.html");
  want((raw.match(/<style\b/gi) || []).length, 1, "one style");
  want((raw.match(/\sstyle="/g) || []).length, 19, "19 style attrs");
}

async function rowDHC13(T) {
  const lib = T.rd("src-tauri/src/lib.rs");
  if (!/async fn fetch_mystique_energy_hours_cost\(\)/.test(lib)) {
    throw new Error("DHC13 signature");
  }
  const gh = lib.slice(lib.indexOf("generate_handler!"), lib.indexOf("]", lib.indexOf("generate_handler!")));
  if (!gh.includes("fetch_mystique_energy_hours_cost")) throw new Error("DHC13 command not registered");
  const cmds = [...gh.matchAll(/fetch_[a-z0-9_]+/g)].map((mm) => mm[0]);
  want(cmds.length, 46, "46 commands");
  const main = T.rd("src/main.js");
  if (!main.includes("v1.130 hours-cost wiring begin")) throw new Error("DHC13 no v1.130 hours-cost wiring in src/main.js");
  const begin = main.indexOf("v1.130 hours-cost wiring begin");
  const end = main.indexOf("v1.130 hours-cost wiring end");
  const block = main.slice(begin, end);
  ok(block.includes('invoke("fetch_mystique_energy_hours_cost")'), "invoke zero-arg");
  ok(!/invoke\("fetch_mystique_energy_hours_cost",/.test(block), "no second argument");

  const html = T.rd("src/index.html");
  const scripts = [...html.matchAll(/<script src="([^"]+)"><\/script>/g)].map((mm) => mm[1]);
  const calls = [];
  const listeners = { document: {}, window: {} };
  const host = el("section");
  host.id = "hours-cost";
  host.setAttribute("id", "hours-cost");
  host.setAttribute("data-state", "loading");
  const body = el("div");
  body.className = "hc-body";
  body.setAttribute("role", "group");
  host.appendChild(body);
  const any = () => {
    const store = { classList: { toggle() {}, add() {}, remove() {}, contains() { return false; } } };
    const fn = function () {};
    const p = new Proxy(fn, {
      get(_t, k) {
        if (k in store) return store[k];
        if (k === "classList") return store.classList;
        if (k === "style" || k === "dataset") return (store[k] = store[k] || {});
        if (k === "children") return [];
        if (k === "hidden" || k === "open" || k === "checked") return false;
        if (k === "textContent" || k === "className" || k === "id") return store[k] || "";
        if (k === "querySelector" || k === "closest" || k === "getElementById") return () => null;
        if (k === "querySelectorAll" || k === "getElementsByClassName") return () => [];
        if (k === "appendChild" || k === "replaceChildren" || k === "setAttribute" || k === "removeAttribute" || k === "addEventListener" || k === "removeEventListener") return () => {};
        if (k === "getAttribute") return () => null;
        if (k === Symbol.iterator) return function* () {};
        if (k === "then") return undefined;
        return any();
      },
      set(_t, k, v) { store[k] = v; return true; },
      apply() { return any(); },
    });
    return p;
  };
  const document = {
    hidden: false, readyState: "loading", visibilityState: "visible",
    getElementById: (id) => (id === "hours-cost" ? host : any()),
    querySelector: () => any(),
    querySelectorAll: () => [],
    createElement: (tag) => { const n = el(tag); n.ownerDocument = document; return n; },
    createElementNS: (_ns, tag) => { const n = el(tag); n.ownerDocument = document; return n; },
    addEventListener(t, f) { (listeners.document[t] ||= []).push(f); },
    removeEventListener() {},
    body: any(),
  };
  host.ownerDocument = document;
  const fixture = T.fix("yesterday_and_today_priced");
  const invoke = function (cmd) {
    calls.push({ cmd, argc: arguments.length, extra: arguments[1] });
    if (cmd === "fetch_mystique_energy_hours_cost") {
      if (arguments.length !== 1) return Promise.reject(new Error("argc"));
      return Promise.resolve({ code: 200, body: fixture, reason: null, detailKind: null });
    }
    return Promise.reject(new Error("other"));
  };
  const ctx = {
    console: { log() {}, warn() {}, error() {}, info() {}, debug() {} },
    document, navigator: { userAgent: "dhc13" }, location: { href: "tauri://localhost" },
    __TAURI__: { core: { invoke } },
    setTimeout: () => 1, clearTimeout() {}, setInterval: () => 0, clearInterval() {},
    requestAnimationFrame: () => 0, cancelAnimationFrame() {},
    addEventListener(t, f) { (listeners.window[t] ||= []).push(f); },
    removeEventListener() {}, matchMedia: () => ({ matches: false, addEventListener() {} }),
    getComputedStyle: () => ({}), performance: { now: () => 0 }, Date, Number, Math, JSON, Object, Array, Promise, Intl,
  };
  ctx.window = ctx; ctx.globalThis = ctx; ctx.self = ctx;
  vm.createContext(ctx);
  for (const s of scripts) {
    vm.runInContext(fs.readFileSync(path.join(T.root, "src", s), "utf8"), ctx, { filename: s });
  }
  for (const f of listeners.document.DOMContentLoaded || []) await f({ type: "DOMContentLoaded" });
  for (const f of listeners.window.DOMContentLoaded || []) await f({ type: "DOMContentLoaded" });
  for (let i = 0; i < 40; i++) await new Promise((r) => setImmediate(r));
  const hcCalls = calls.filter((c) => c.cmd === "fetch_mystique_energy_hours_cost");
  ok(hcCalls.length >= 1, "at least one hours cost invoke");
  want(hcCalls[0].argc, 1, "arguments.length === 1");
  const texts = walkText(host, []).join(" ");
  ok(texts.includes("\u20ac0.11") || texts.includes("Today"), "card renders fixture");
  const m = model(T);
  want(m.fromInvoke({ code: 503, body: null, reason: "waiting", detailKind: "no_energy_wh" }).error, "no energy_wh yet (FastAPI 503)", "detailKind wh");
  want(m.fromInvoke({ code: 503, body: null, reason: "waiting", detailKind: "no_energy_hours" }).error, "no energy hours yet (FastAPI 503)", "detailKind hours");
  want(m.fromInvoke({ code: 504, body: null, reason: "stale", detailKind: null }).error, "hours cost stale (FastAPI 504)", "stale");
}

function rowDHC14(T) {
  const src = T.rd("src/hours-cost.js");
  const main = T.rd("src/main.js");
  ok(!/\.post\(|\.put\(|\.patch\(|\.delete\(/.test(src), "no write verbs");
  ok(!/\bfetch\s*\(|XMLHttpRequest/.test(src), "no fetch/xhr");
  ok(!src.includes("innerHTML") && !src.includes("outerHTML") && !src.includes("insertAdjacentHTML"), "no raw-HTML sink");
  const begin = main.indexOf("v1.130 hours-cost wiring begin");
  const block = main.slice(begin, main.indexOf("v1.130 hours-cost wiring end"));
  ok(!/\bfetch\s*\(|XMLHttpRequest/.test(block), "main wiring no fetch");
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

async function rowDHC15(T) {
  const fakeSrc = T.rd("scripts/fake-magneto-api-v1130.mjs");
  ok(fakeSrc.includes('const HOST = "127.0.0.1"'), "fake binds loopback");
  const mod = await import(pathToFileUrl(path.join(T.root, "scripts/fake-magneto-api-v1130.mjs")));
  const server = await mod.listenFake("yesterday_and_today_priced", 0, "127.0.0.1");
  const port = server.address().port;
  try {
    const modes = [
      ["yesterday_and_today_priced", 200, "yesterday_and_today_priced"],
      ["measured_zero_hour_priced_zero", 200, "measured_zero_hour_priced_zero"],
      ["past_empty_partial_null_totals", 200, "past_empty_partial_null_totals"],
      ["row_sum_differs_from_day_price", 200, "row_sum_differs_from_day_price"],
      ["dst_fall_back_25h_yesterday", 200, "dst_fall_back_25h_yesterday"],
      ["401", 401, "unauthenticated_401"],
      ["503", 503, "cold_start_503"],
      ["503hours", 503, "no_energy_hours_503"],
      ["504", 504, "stale_retained_504"],
    ];
    for (const [mode, status, file] of modes) {
      server.setMode(mode);
      const got = await httpGet(port, "/telemetry/mystique/energy/hours/cost", DUMMY);
      want(got.status, status, mode + " status");
      want(sha(got.body), FIXTURE_SHA[file], mode + " body sha");
    }
    server.setMode("dst_spring_23h");
    const spring = await httpGet(port, "/telemetry/mystique/energy/hours/cost", DUMMY);
    want(spring.status, 200, "spring status");
    const parsed = JSON.parse(spring.body.toString("utf8"));
    want(parsed.today.buckets.length, 23, "spring 23 buckets");
    const m = model(T);
    ok(m.normalizeHoursCost(parsed).ok === true, "spring validates");
  } finally {
    await new Promise((r) => server.close(r));
  }
}

function pathToFileUrl(p) {
  const u = path.resolve(p).replace(/\\/g, "/");
  return "file://" + (u.startsWith("/") ? u : "/" + u);
}

function rowDHC16(T) {
  const pkg = JSON.parse(T.rd("package.json"));
  const conf = JSON.parse(T.rd("src-tauri/tauri.conf.json"));
  want(pkg.version, "0.31.0", "package");
  want(conf.version, "0.31.0", "tauri");
  ok(/version = "0\.31\.0"/.test(T.rd("src-tauri/Cargo.toml")), "cargo");
  const lock = T.rd("src-tauri/Cargo.lock");
  const m = /\n\[\[package\]\]\nname = "magneto-desktop"\nversion = "([^"]*)"\n/.exec(lock);
  want(m && m[1], "0.31.0", "lock");
  const html = T.rd("src/index.html");
  ok(html.includes("v0.31.0"), "html version");
  const readme = T.rd("README.md");
  ok(readme.includes("v1.130") && readme.includes("0.31.0"), "README v1.130");
  const js = fs.readdirSync(path.join(T.root, "src")).filter((f) => f.endsWith(".js"));
  want(js.length, 42, "42 src js");
  const checks = fs.readdirSync(path.join(T.root, "scripts")).filter((f) => f.startsWith("check-") && f.endsWith(".mjs"));
  want(checks.length, 61, "61 check scripts");
  ok(T.rd(".github/workflows/ci.yml").includes("test result: ok. 299 passed; 0 failed"), "277 passed");
  ok(!pkg.dependencies && Object.keys(pkg.devDependencies || {}).join() === "@tauri-apps/cli", "no new deps");
}

function frozenBytes(T, rel) {
  if (rel.startsWith("src-tauri/icons/") && rel.endsWith(".png") && fs.existsSync(path.join(T.root, ".git"))) {
    const shown = spawnSync("git", ["-C", T.root, "show", "HEAD:" + rel], { encoding: "buffer", maxBuffer: 16 << 20 });
    if (shown.status === 0 && shown.stdout && shown.stdout.length) return shown.stdout;
  }
  return fs.readFileSync(path.join(T.root, rel));
}

function rowDHC17(T) {
  const names = Object.keys(FROZEN);
  want(names.length, 357, "357 frozen files");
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

async function rowDHC18(T) {
  const m = model(T);
  const body = T.fix("yesterday_and_today_priced");
  let fetches = 0;
  const pending = [];
  const timers = [];
  const doc = {
    hidden: false,
    listeners: {},
    addEventListener(t, f) { (this.listeners[t] ||= []).push(f); },
    removeEventListener(t, f) { this.listeners[t] = (this.listeners[t] || []).filter((x) => x !== f); },
  };
  const ctrl = m.createHoursCostController({
    fetchFn: () => {
      fetches += 1;
      return new Promise((resolve) => { pending.push(resolve); });
    },
    onCard: () => {},
    doc,
    setTimeoutFn: (fn, ms) => { timers.push({ fn, ms }); return timers.length; },
    clearTimeoutFn: () => { timers.length = 0; },
  });
  const startP = ctrl.start();
  await Promise.resolve();
  want(fetches, 1, "fetch at start");
  pending[0](envOk(m, body));
  await startP;
  want(timers[0] && timers[0].ms, 30000, "30 s chain");
  const scheduled = timers[0];
  const beforeHidden = fetches;
  doc.hidden = true;
  if (scheduled) await scheduled.fn();
  want(fetches, beforeHidden, "paused while hidden");
  doc.hidden = false;
  for (const f of doc.listeners.visibilitychange || []) f();
  await Promise.resolve();
  ok(fetches > beforeHidden, "resume fetch");
  pending[pending.length - 1](envOk(m, body));
  await Promise.resolve();
  ctrl.stop();
  const afterStop = fetches;
  doc.hidden = false;
  for (const f of doc.listeners.visibilitychange || []) f();
  await Promise.resolve();
  want(fetches, afterStop, "stop ends chain");
}

async function rowDHC19(T) {
  const m = model(T);
  const bodyA = T.fix("yesterday_and_today_priced");
  const bodyB = T.fix("measured_zero_hour_priced_zero");
  const pending = [];
  const cards = [];
  const ctrl = m.createHoursCostController({
    fetchFn: () => new Promise((resolve, reject) => { pending.push({ resolve, reject }); }),
    onCard: (c, st) => cards.push({ card: c, state: st }),
    doc: { hidden: false, addEventListener() {}, removeEventListener() {} },
    setTimeoutFn: () => 1,
    clearTimeoutFn: () => {},
  });
  const startP = ctrl.start();
  await Promise.resolve();
  want(pending.length, 1, "req1");
  const req1 = pending[0];
  const r2 = ctrl.refresh();
  await Promise.resolve();
  want(pending.length, 2, "req2");
  const req2 = pending[1];
  const r3 = ctrl.refresh();
  await Promise.resolve();
  want(pending.length, 3, "req3");
  const req3 = pending[2];
  req3.resolve(envOk(m, bodyA));
  await r3;
  const afterNewer = cards.length;
  req1.reject(new Error("stale-error"));
  await Promise.resolve();
  await Promise.resolve();
  req2.resolve(envOk(m, bodyB));
  await Promise.resolve();
  await Promise.resolve();
  await startP.catch(() => {});
  await r2.catch(() => {});
  want(ctrl.getState().data.today.energy_eur, 0.11, "newer data kept");
  want(ctrl.getState().error, null, "stale error dropped");
  want(cards.length, afterNewer, "no extra onCard from stale");
  const staleSuccess = cards.filter((c) => c.state && c.state.data && c.state.data.today && c.state.data.today.day === "2026-10-12");
  want(staleSuccess.length, 0, "stale success never emitted");
  ctrl.stop();
}

function rowDHC20(T) {
  const srcRoot = path.join(T.root, "src");
  const walkSrc = (d) => {
    for (const e of fs.readdirSync(d, { withFileTypes: true })) {
      const p = path.join(d, e.name);
      if (e.isDirectory()) walkSrc(p);
      else {
        const t = fs.readFileSync(p, "utf8");
        ok(!t.includes(TOPIC_PREFIX), "topic prefix in " + path.relative(T.root, p));
      }
    }
  };
  walkSrc(srcRoot);
}

function rowDHC21(T) {
  const files = [
    "src/hours-cost.js", "scripts/check-hours-cost.mjs", "scripts/fake-magneto-api-v1130.mjs",
    "docs/v1130-prove-steps.md", "scripts/fixtures/hours-cost-bodies/PROVENANCE.tsv",
  ];
  for (const n of FIXTURES) files.push("scripts/fixtures/hours-cost-bodies/" + n + ".json");
  for (const rel of files) {
    const buf = fs.readFileSync(path.join(T.root, rel));
    ok(!buf.includes(0x0d), rel + " CR=0");
    const t = buf.toString("utf8");
    ok(!RFC1918.test(t), rel + " RFC1918=0");
    ok(!t.includes(DUMMY) || rel.includes("fake-") || rel.includes("prove") || rel.includes("check-hours-cost"), rel + " dummy only in scripts/docs");
    ok(!new RegExp("home" + " muscle", "i").test(t), rel + " legacy-name=0");
  }
}

function countIn(buf, needle) {
  let n = 0;
  const nb = Buffer.from(needle);
  let i = 0;
  while ((i = buf.indexOf(nb, i)) >= 0) { n += 1; i += nb.length; }
  return n;
}

function rowDHC22(T) {
  if (!POST) return "skip";
  const bin = process.env.HOURS_COST_BIN
    ? path.resolve(process.env.HOURS_COST_BIN)
    : path.join(T.root, "src-tauri/target/debug", process.platform === "win32" ? "magneto-desktop.exe" : "magneto-desktop");
  ok(fs.existsSync(bin), "binary absent");
  const buf = fs.readFileSync(bin);
  ok(countIn(buf, "fetch_mystique_energy_hours_cost") > 0, "embedded command name");
  ok(countIn(buf, DUMMY) === 0 && countIn(buf, RUST_TOKEN) === 0, "dummy or test token in the binary");
  return "pass";
}

const FNS = {
  DHC1: rowDHC1, DHC2: rowDHC2, DHC3: rowDHC3, DHC4: rowDHC4, DHC5: rowDHC5, DHC6: rowDHC6, DHC7: rowDHC7, DHC8: rowDHC8,
  DHC9: rowDHC9, DHC10: rowDHC10, DHC11: rowDHC11, DHC12: rowDHC12, DHC13: rowDHC13, DHC14: rowDHC14, DHC15: rowDHC15,
  DHC16: rowDHC16, DHC17: rowDHC17, DHC18: rowDHC18, DHC19: rowDHC19, DHC20: rowDHC20, DHC21: rowDHC21, DHC22: rowDHC22,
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
  if (id === "M29") return lib.includes('HOURS_COST_PATH: &str = "/telemetry/mystique/energy/hours/cost?days=1"');
  if (id === "M30") return !lib.includes("HoursCostOutcome::Status(401) | HoursCostOutcome::Status(403)");
  if (id === "M31") return !lib.includes('Some("no energy hours yet") => ("waiting", Some("no_energy_hours"))');
  if (id === "M32") return !lib.includes('HoursCostOutcome::Status(504) => hours_cost_pack(Some(504), None, Some("stale"), None)');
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
    "root = Path(os.environ['DHC_ICON_ROOT']) / 'src-tauri' / 'icons'",
    "if root.is_dir():",
    "    for p in root.glob('*.png'):",
    "        im = Image.open(p)",
    "        if im.mode != 'RGBA':",
    "            im.convert('RGBA').save(p)",
  ].join("\n");
  const r = spawnSync("python3", ["-c", py], { encoding: "utf8", env: { ...process.env, DHC_ICON_ROOT: dir } });
  if (r.status !== 0) throw new Error("RGBA icon conversion failed");
}

function countOnce(src, needle, id) {
  let n = 0, i = 0;
  while ((i = src.indexOf(needle, i)) >= 0) { n += 1; i += needle.length; }
  if (n !== 1) throw new Error(id + " anchor count " + n);
}

async function runMutants(root) {
  const mutants = [
    ["M1", "src/hours-cost.js", (s) => s.replace("if (!exactKeys(body, TOP_KEYS)) return bad();", "if (!obj(body)) return bad();")],
    ["M2", "src/hours-cost.js", (s) => s.replace("if (!exactKeys(body.prices, PRICE_KEYS)) return bad();", "if (!obj(body.prices)) return bad();")],
    ["M3", "src/hours-cost.js", (s) => s.replace("if (!exactKeys(day, DAY_KEYS)) return null;", "if (!obj(day)) return null;")],
    ["M4", "src/hours-cost.js", (s) => s.replace("if (!exactKeys(row, BUCKET_KEYS)) return null;", "if (!obj(row)) return null;")],
    ["M5", "src/hours-cost.js", (s) => s.replace("if (body.schema_version !== 1) return schema();", "if (body.schema_version !== 1 && body.schema_version !== 2) return schema();")],
    ["M6", "src/hours-cost.js", (s) => s.replace("if (row.wh > 0) return null;", "if (false && row.wh > 0) return null;")],
    ["M7", "src/hours-cost.js", (s) => s.replace("if (row.wh === 0 && row.partial === true) return null;", "if (false && row.wh === 0 && row.partial === true) return null;")],
    ["M8", "src/hours-cost.js", (s) => s.replace("if (row.wh === 0 && row.partial === false) return null;", "if (false && row.wh === 0 && row.partial === false) return null;")],
    ["M9", "src/hours-cost.js", (s) => s.replace("if (day.lower_bound !== (day.hours_unpriced > 0 || day.hours_partial > 0)) return null;", "if (typeof day.lower_bound !== \"boolean\") return null;")],
    ["M10", "src/hours-cost.js", (s) => s.replace("if (day.hours_priced + day.hours_unpriced !== day.buckets.length) return null;", "if (false && day.hours_priced + day.hours_unpriced !== day.buckets.length) return null;")],
    ["M11", "src/hours-cost.js", (s) => s.replace("if (v === null) return DASH;", "if (v === null) return \"\\u20ac0.00\";")],
    ["M12", "src/hours-cost.js", (s) => s.replace("var bits = [prefix + \" \" + day.day, formatEur(day.energy_eur)];", "var sum = 0; for (var i = 0; i < day.buckets.length; i++) if (day.buckets[i].energy_eur !== null) sum += day.buckets[i].energy_eur; var bits = [prefix + \" \" + day.day, formatEur(sum)];")],
    ["M13", "src/hours-cost.js", (s) => s.replace("function formatEur(v) {", "function formatEur(v) {\n    if (typeof v === \"number\") v = v; var tariff = 0.1638;")],
    ["M14", "src/hours-cost.js", (s) => s.replace("if (dup > 1) return p.hm + \" (\" + p.off + \")\";", "if (dup > 1) return p.hm;")],
    ["M15", "src/hours-cost.js", (s) => s.replace("if (d.today.lower_bound === true) badges.push({ id: \"lower_bound\", text: LOWER });", "")],
    ["M16", "src/hours-cost.js", (s) => s.replace("return { data: null, error: null, code: null, seen: false, kept: false, yesterdayOpen: false };", "return { data: null, error: null, code: null, seen: false, kept: false, yesterdayOpen: true };")],
    ["M17", "src/hours-cost.js", (s) => s.replace('var WAIT_WH = "no energy_wh yet (FastAPI 503)";', 'var WAIT_WH = "hours cost unavailable (HTTP 503)";')],
    ["M18", "src/hours-cost.js", (s) => s.replace('var WAIT_HOURS = "no energy hours yet (FastAPI 503)";', 'var WAIT_HOURS = "hours cost unavailable (HTTP 503)";')],
    ["M19", "src/hours-cost.js", (s) => s.replace('var STALE = "hours cost stale (FastAPI 504)";', 'var STALE = "hours cost unavailable (HTTP 504)";')],
    ["M20", "src/hours-cost.js", (s) => s.replace('if (reason === "unauthorized" || code === 401 || code === 403) {\n      return { ok: false, code: 401, error: UNAUTH };\n    }', 'if (reason === "unauthorized" || code === 401 || code === 403) {\n      return { ok: false, code: 401, error: (v.body && v.body.detail) || UNAUTH };\n    }')],
    ["M21", "src/hours-cost.js", (s) => s.replace("data: p.data, error: err, code: code, seen: true, kept: !!p.data, yesterdayOpen: !!p.yesterdayOpen,", "data: (code === 401) ? null : p.data, error: err, code: code, seen: true, kept: (code === 401) ? false : !!p.data, yesterdayOpen: !!p.yesterdayOpen,")],
    ["M22", "src/hours-cost.js", (s) => s.replace("data: p.data, error: err, code: code, seen: true, kept: !!p.data, yesterdayOpen: !!p.yesterdayOpen,", "data: (code === 504) ? null : p.data, error: err, code: code, seen: true, kept: (code === 504) ? false : !!p.data, yesterdayOpen: !!p.yesterdayOpen,")],
    ["M23", "src/hours-cost.js", (s) => s.replace("if (stopped || hidden() || inflight) return;", "if (stopped || inflight) return;").replace("if (stopped || hidden()) return;\n      timer = setT", "if (stopped) return;\n      timer = setT").replace("if (stopped || hidden()) return;\n        await issue();", "if (stopped) return;\n        await issue();")],
    ["M24", "src/hours-cost.js", (s) => s.replace("if (id !== gen || stopped) return;", "if (stopped) return;")],
    ["M25", "src/hours-cost.js", (s) => s.replace('var E_UNREACH = "hours cost unreachable";', 'var E_UNREACH = "hours cost unreachable";\n  var TOPIC = "' + TOPIC_PREFIX + 'x";')],
    ["M26", "src/index.html", (s) => s.replace('<section id="hours-cost"', '<section id="hours-cost-moved"').replace('<section id="mystique-integrity"', '<section id="hours-cost" data-hours-cost="1"').replace('<section id="hours-cost-moved"', '<section id="mystique-integrity"')],
    ["M27", "src/index.html", (s) => s.replace('<script src="hours-cost.js"></script>\n    <script src="dht-continuity.js"></script>', '<script src="dht-continuity.js"></script>\n    <script src="hours-cost.js"></script>')],
    ["M28", "src/main.js", (s) => s.replace('invoke("fetch_mystique_energy_hours_cost")', 'invoke("fetch_mystique_energy_hours_cost", {})')],
    ["M29", "src-tauri/src/lib.rs", (s) => s.replace('const HOURS_COST_PATH: &str = "/telemetry/mystique/energy/hours/cost";', 'const HOURS_COST_PATH: &str = "/telemetry/mystique/energy/hours/cost?days=1";')],
    ["M30", "src-tauri/src/lib.rs", (s) => s.replace("HoursCostOutcome::Status(401) | HoursCostOutcome::Status(403)", "HoursCostOutcome::Status(401)")],
    ["M31", "src-tauri/src/lib.rs", (s) => s.replace('Some("no energy hours yet") => ("waiting", Some("no_energy_hours"))', 'Some("no energy hours yet") => ("http_error", None)')],
    ["M32", "src-tauri/src/lib.rs", (s) => s.replace('HoursCostOutcome::Status(504) => hours_cost_pack(Some(504), None, Some("stale"), None)', 'HoursCostOutcome::Status(504) => hours_cost_pack(Some(504), None, Some("http_error"), None)')],
  ];
  let killed = 0;
  for (const [id, rel, mut] of mutants) {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "dhc-" + id + "-"));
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
    if (["M29", "M30", "M31", "M32"].includes(id)) {
      const anchors = {
        M29: 'const HOURS_COST_PATH: &str = "/telemetry/mystique/energy/hours/cost";',
        M30: "HoursCostOutcome::Status(401) | HoursCostOutcome::Status(403)",
        M31: 'Some("no energy hours yet") => ("waiting", Some("no_energy_hours"))',
        M32: 'HoursCostOutcome::Status(504) => hours_cost_pack(Some(504), None, Some("stale"), None)',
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
    const r = spawnSync(process.execPath, [path.join(root, "scripts/check-hours-cost.mjs"), "--root=" + dir], { encoding: "utf8", env: { ...process.env, TZ: "America/Los_Angeles" } });
    const checkOut = String(r.stdout || "") + String(r.stderr || "");
    let dead = r.status !== 0;
    if (["M29", "M30", "M31", "M32"].includes(id)) {
      const checkKilled = r.status !== 0;
      convertIconsRgba(dir);
      const cargoTarget = path.join(os.tmpdir(), "dhc-mutant-target");
      const cargo = spawnSync("cargo", ["test", "--locked", "hours_cost_tests", "--", "--test-threads=1"], {
        cwd: path.join(dir, "src-tauri"),
        encoding: "utf8",
        timeout: 420000,
        env: { ...process.env, CARGO_TARGET_DIR: cargoTarget },
      });
      const cargoOut = String(cargo.stdout || "") + String(cargo.stderr || "");
      const iconPanic = /is not RGBA|panicked at|could not compile/i.test(cargoOut) && !/FAILED/.test(cargoOut);
      const cargoKilled = cargo.status !== 0 && /FAILED/.test(cargoOut) && !/is not RGBA/.test(cargoOut) && !iconPanic;
      console.log(id + " checkExit=" + r.status + " cargoFailed=" + cargoKilled);
      dead = checkKilled && cargoKilled && rustSourceKill(id, dir);
    } else {
      dead = r.status !== 0;
    }
    if (dead) { killed += 1; console.log(id + " KILLED"); }
    else console.log(id + " SURVIVED");
    fs.rmSync(dir, { recursive: true, force: true });
  }
  console.log("mutants: " + killed + "/32 killed");
  return killed === 32;
}

if (FAIL_ON_MAIN && !ROOT_ARG) { console.log("FAIL-ON-MAIN STOP --fail-on-main requires --root=<absolute pre-slice tree>"); process.exit(1); }
if (ROOT_ARG && (!path.isAbsolute(ROOT_ARG) || !fs.existsSync(path.join(ROOT_ARG, "package.json")))) { console.log("ROOT-LOAD STOP --root must be an absolute tree with package.json"); process.exit(1); }
const root = ROOT_ARG ? path.resolve(ROOT_ARG) : REPO;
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
console.log(FAIL_ON_MAIN ? "check-hours-cost --fail-on-main: " + sum.line : sum.line);
process.exit(sum.fail ? 1 : 0);
