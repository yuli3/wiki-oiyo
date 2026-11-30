#!/usr/bin/env node
// 모든 테스트 파일이 실제로 실행되는지 검사한다.
//
// 이 저장소는 `node --test <파일…>`로 테스트를 하나씩 적어서 돌린다. 새 *.test.* 파일을
// 만들고 CI(.github/workflows/*.yml, 또는 CI가 npm run으로 부르는 스크립트)에 적지 않으면
// 한 번도 돌지 않는다. 2026-11-30 점검에서 4개 저장소에 그런 테스트가 53개 있었고 그중 3개는
// 이미 깨져 있었다. 그래서 문서 당부 대신 이 검사로 막는다(pre-commit과 CI에서 실행).
//
//   node scripts/check-test-wiring.mjs
//
// 고치는 법: 빌드 결과(dist)가 필요 없는 테스트는 CI가 부르는 테스트 스크립트에,
// dist를 읽는 테스트는 CI의 빌드 다음 단계에 경로(또는 glob)를 적는다.
// 일부러 돌리지 않는 테스트는 파일을 지운다. 예외 목록은 두지 않는다.
import { execFileSync } from "node:child_process"
import { readFileSync, readdirSync, existsSync } from "node:fs"
import { join } from "node:path"

const TEST_FILE = /\.test\.(?:[cm]?[jt]sx?)$/
const TEST_REF = /[\w./*{},[\]-]+\.test\.(?:[cm]?[jt]sx?)/g

const tracked = execFileSync("git", ["ls-files", "-z"], { encoding: "utf8" })
  .split("\0")
  .filter((f) => TEST_FILE.test(f) && !f.includes("node_modules/"))

// CI가 실제로 부르는 것만 센다: 워크플로 본문 + 거기서 `npm run X`·`npm test`로 닿는
// package.json 스크립트(그 스크립트가 다시 부르는 스크립트까지).
const scripts = JSON.parse(readFileSync("package.json", "utf8")).scripts ?? {}
let haystack = ""
const wf = ".github/workflows"
if (existsSync(wf)) {
  for (const name of readdirSync(wf)) {
    if (/\.ya?ml$/.test(name)) haystack += "\n" + readFileSync(join(wf, name), "utf8")
  }
}
const NPM_CALL = /\bnpm(?:\s+run(?:-script)?\s+([\w:.-]+)|\s+(test|t)\b)/g
const seen = new Set()
const queue = [haystack]
while (queue.length) {
  for (const m of queue.shift().matchAll(NPM_CALL)) {
    const name = m[1] ?? "test"
    if (seen.has(name) || !(name in scripts)) continue
    seen.add(name)
    haystack += "\n" + scripts[name]
    queue.push(scripts[name])
  }
}

// glob(*, **, ?, {a,b})를 정규식으로 바꾼다. 셸·node --test가 쓰는 정도만.
function globToRegExp(glob) {
  let re = ""
  let depth = 0
  for (let i = 0; i < glob.length; i++) {
    const c = glob[i]
    if (c === "*") {
      if (glob[i + 1] === "*") {
        re += glob[i + 2] === "/" ? "(?:.*/)?" : ".*"
        i += glob[i + 2] === "/" ? 2 : 1
      } else re += "[^/]*"
    } else if (c === "?") re += "[^/]"
    else if (c === "{") (depth++, (re += "(?:"))
    else if (c === "}" && depth) (depth--, (re += ")"))
    else if (c === "," && depth) re += "|"
    else re += c.replace(/[.+^$()|[\]\\]/g, "\\$&")
  }
  return new RegExp(`^(?:\\./)?${re}$`)
}

const patterns = [...new Set(haystack.match(TEST_REF) ?? [])].map(globToRegExp)
const orphans = tracked.filter((f) => !patterns.some((re) => re.test(f)))

if (orphans.length) {
  console.error(`테스트 연결 검사: CI에서 돌지 않는 테스트 파일 ${orphans.length}개`)
  for (const f of orphans) console.error(`  - ${f}`)
  console.error(
    "CI가 부르는 테스트 스크립트(빌드 전) 또는 .github/workflows/ci.yml의 빌드 다음 단계(dist를 읽는 테스트)에 경로를 적으세요.",
  )
  process.exit(1)
}
console.log(`테스트 연결 검사: ${tracked.length}개 모두 실행됨`)
