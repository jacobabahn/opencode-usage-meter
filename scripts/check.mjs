// Static checks for the published plugin: manifest, entry point and message catalogs.
import { readFileSync, readdirSync, existsSync } from "node:fs";
import { createRequire } from "node:module";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

// ESLint's own parser, so no extra dependency.
const require = createRequire(import.meta.url);
const espree = createRequire(require.resolve("eslint"))("espree");

const root = process.argv[2] ?? fileURLToPath(new URL("..", import.meta.url));
const fail = [];
const manifest = readFileSync(join(root, "plugin.toml"), "utf8");
for (const field of ["id = ", "name = ", "version = ", "contract = ", "description = "]) {
  if (!manifest.includes(field)) fail.push(`plugin.toml is missing ${field.trim()}`);
}
if (!manifest.includes('id = "opencode-usage-meter"')) fail.push("Unexpected Usage Meter plugin id");
for (const file of ["init.js", "icons/usage.svg"]) {
  if (!existsSync(join(root, file))) fail.push(`${file} is missing`);
}

// The keys an expression can produce, as a regular expression; what is only known at run time matches anything.
const ANY = ".+";
const escape = (text) => text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
function keys(node) {
  if (node.type === "Literal") return escape(String(node.value));
  if (node.type === "BinaryExpression" && node.operator === "+") return keys(node.left) + keys(node.right);
  if (node.type === "ConditionalExpression") return `(?:${keys(node.consequent)}|${keys(node.alternate)})`;
  return ANY;
}
// Each key a conditional names must exist on its own, not just one of them.
function branches(node) {
  return node.type === "ConditionalExpression" ? [...branches(node.consequent), ...branches(node.alternate)] : [node];
}

const literals = new Set();
const requested = new Map();
function visit(node, file) {
  if (Array.isArray(node)) return node.forEach((child) => visit(child, file));
  if (!node || typeof node.type !== "string") return;
  if (node.type === "Literal" && typeof node.value === "string") literals.add(node.value);
  if (node.type === "CallExpression" && node.callee.object?.name === "f" && node.callee.property?.name === "t") {
    for (const branch of branches(node.arguments[0])) {
      const pattern = keys(branch);
      if (pattern !== ANY) requested.set(pattern, `${file}:${node.loc.start.line}`);
    }
  }
  for (const child of Object.values(node)) if (child && typeof child === "object") visit(child, file);
}
for (const file of readdirSync(root).filter((name) => name.endsWith(".js"))) {
  visit(espree.parse(readFileSync(join(root, file), "utf8"), { ecmaVersion: "latest", loc: true, ecmaFeatures: { globalReturn: true } }).body, file);
}

const catalogs = Object.fromEntries(["en", "es"].map((locale) => [locale, JSON.parse(readFileSync(join(root, "locales", `${locale}.json`), "utf8"))]));
const placeholders = (text) => [...new Set(String(text).match(/\{\{[^{}]+\}\}/g))].sort().join(" ");
for (const [one, other] of [["en", "es"], ["es", "en"]]) {
  for (const key of Object.keys(catalogs[one])) {
    if (!(key in catalogs[other])) fail.push(`${other}: missing ${key}`);
    else if (one === "en" && placeholders(catalogs.en[key]) !== placeholders(catalogs.es[key])) fail.push(`${key}: en and es have different placeholders`);
  }
}

// Plural forms are stored as <key>.one and <key>.other and asked for as <key>.
const known = [...new Set(Object.keys(catalogs.en).flatMap((key) => [key, key.replace(/\.(zero|one|two|few|many|other)$/, "")]))];
const patterns = [...requested].map(([pattern, where]) => [new RegExp(`^${pattern}$`), where]);
for (const [pattern, where] of patterns) {
  if (!known.some((key) => pattern.test(key))) fail.push(`${where}: no catalog key matches ${pattern}`);
}
for (const key of Object.keys(catalogs.en)) {
  const base = key.replace(/\.(zero|one|two|few|many|other)$/, "");
  if (![key, base].some((name) => literals.has(name) || patterns.some(([pattern]) => pattern.test(name)))) fail.push(`unused key ${key}`);
}

if (fail.length) {
  console.error(fail.join("\n"));
  process.exit(1);
}
console.log(`OK: manifest, entry point and ${Object.keys(catalogs.en).length} catalog keys in en + es`);
