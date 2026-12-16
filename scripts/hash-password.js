import { hashPassword } from '../server/auth-hash.js';

const pw = process.argv[2];
if (!pw || pw.length < 8) {
  console.error('Usage: npm run hash-password -- "a password of 8+ characters"');
  process.exit(1);
}
console.log(hashPassword(pw));
