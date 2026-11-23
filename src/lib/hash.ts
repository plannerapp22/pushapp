import { sha256 } from '@noble/hashes/sha2.js'
import { bytesToHex, utf8ToBytes } from '@noble/hashes/utils.js'

// SHA-256 of an E.164 number (with +), as lowercase hex. Must match profiles.phone_hash.
export function hashPhone(e164: string): string {
  return bytesToHex(sha256(utf8ToBytes(e164)))
}
