#!/usr/bin/env node
// Resolves merge conflicts in i18n locale JSON by a 3-way key merge: union of keys, and a key both
// sides changed takes upstream's value. Used by the fork sync; see docs/fork-releases.md.
//   node config/scripts/fork/merge-locale-json.mjs --resolve-conflicts   resolve + `git add` every conflicted locale file
import { execFileSync } from 'node:child_process'
import { writeFileSync } from 'node:fs'

const LOCALE_PATH = /^(src\/renderer|mobile)\/src\/i18n\/locales\/[^/]+\.json$/
const isObject = (v) => v !== null && typeof v === 'object' && !Array.isArray(v)
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b)

/** base/ours/theirs may be undefined (key absent). `theirs` is upstream. */
export function mergeValue(base, ours, theirs) {
  if (same(ours, theirs)) {
    return ours
  }
  // A deletion never beats a surviving key: a stale string is harmless, a missing one breaks the UI.
  if (ours === undefined || same(ours, base)) {
    return theirs ?? ours
  }
  if (theirs === undefined || same(theirs, base)) {
    return ours
  }
  if (isObject(ours) && isObject(theirs)) {
    return mergeObjects(isObject(base) ? base : {}, ours, theirs)
  }
  return theirs
}

function mergeObjects(base, ours, theirs) {
  const keys = Object.keys(theirs)
  // Fork-only keys keep their place after the neighbour that precedes them in our file.
  let previous = null
  for (const key of Object.keys(ours)) {
    if (!(key in theirs)) {
      keys.splice(previous === null ? 0 : keys.indexOf(previous) + 1, 0, key)
    }
    previous = key in theirs ? key : previous
  }
  const merged = {}
  for (const key of keys) {
    const value = mergeValue(base[key], ours[key], theirs[key])
    if (value !== undefined) {
      merged[key] = value
    }
  }
  return merged
}

export function mergeLocaleJson(baseText, oursText, theirsText) {
  const base = baseText ? JSON.parse(baseText) : {}
  return `${JSON.stringify(mergeValue(base, JSON.parse(oursText), JSON.parse(theirsText)), null, 2)}\n`
}

const git = (...args) => execFileSync('git', args, { encoding: 'utf8', maxBuffer: 1 << 28 })
const stage = (n, path) => {
  try {
    return git('show', `:${n}:${path}`)
  } catch {
    return ''
  }
}

function resolveConflicts() {
  const conflicted = git('diff', '--name-only', '--diff-filter=U').split('\n').filter(Boolean)
  for (const path of conflicted.filter((p) => LOCALE_PATH.test(p))) {
    writeFileSync(path, mergeLocaleJson(stage(1, path), stage(2, path), stage(3, path)))
    git('add', path)
    console.log(`Merged ${path}`)
  }
}

if (process.argv[1] && import.meta.filename === process.argv[1]) {
  if (process.argv[2] !== '--resolve-conflicts') {
    throw new Error('usage: merge-locale-json.mjs --resolve-conflicts')
  }
  resolveConflicts()
}
