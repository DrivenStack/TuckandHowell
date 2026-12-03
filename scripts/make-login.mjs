/**
 * Set the app's login in .env.
 *
 *   node scripts/make-login.mjs <username> [password]
 *
 * With no password, a strong one is made up. The password is printed once and never stored:
 * .env gets only its scrypt hash (same format as src/lib/auth/crypto.ts). A session secret is
 * added if .env has none. Changing the password signs everyone out only if you also change
 * app_session_secret.
 */
import { randomBytes, randomInt, scryptSync } from "node:crypto";
import fs from "node:fs";

const [username, given] = process.argv.slice(2);
if (!username) {
  console.error("Usage: node scripts/make-login.mjs <username> [password]");
  process.exit(1);
}

// Easy to read out loud and type: no 0/O, 1/l/I
const ALPHABET = "ABCDEFGHJKMNPQRSTUVWXYZabcdefghjkmnpqrstuvwxyz23456789";
const group = () => Array.from({ length: 4 }, () => ALPHABET[randomInt(ALPHABET.length)]).join("");
const password = given ?? `${group()}-${group()}-${group()}`;
if (password.length < 10) {
  console.error("Use a password of 10 characters or more.");
  process.exit(1);
}

const salt = randomBytes(16);
const hash = scryptSync(password.normalize("NFKC"), salt, 64);
const values = {
  app_login_username: username.trim().toLowerCase(),
  app_login_password_hash: `scrypt:${salt.toString("base64url")}:${hash.toString("base64url")}`,
};

const file = ".env";
let env = fs.existsSync(file) ? fs.readFileSync(file, "utf8") : "";
const eol = env.includes("\r\n") ? "\r\n" : "\n";
if (!/^app_session_secret=.+/m.test(env)) values.app_session_secret = randomBytes(32).toString("base64url");
for (const [k, v] of Object.entries(values)) {
  const line = `${k}=${v}`;
  const re = new RegExp(`^${k}=.*$`, "m");
  env = re.test(env) ? env.replace(re, line) : `${env}${env && !env.endsWith("\n") ? eol : ""}${line}${eol}`;
}
fs.writeFileSync(file, env);

console.log(`Login saved in ${file}. Restart the app to use it.`);
console.log(`  Username: ${values.app_login_username}`);
console.log(`  Password: ${password}`);
