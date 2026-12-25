import { Buffer } from 'node:buffer'
import { timingSafeEqual } from 'node:crypto'

export function equals(a: string, b: string) {
  if (!a || !b) return false
  const x = Buffer.from(a),
    y = Buffer.from(b)
  return x.length === y.length && timingSafeEqual(x, y)
}

const bytes = (value: string) => new TextEncoder().encode(value)

// Domain-separated authenticated encryption and token lookup keys. Only the
// application has the root secret. No plaintext TMS key is stored in Postgres.
export class Vault {
  private key: Promise<CryptoKey>
  private mac: Promise<CryptoKey>
  constructor(secret: string) {
    if (!/^[a-f0-9]{64}$/i.test(secret)) throw new Error('Invalid encryption configuration')
    const root = crypto.subtle.importKey(
      'raw',
      new Uint8Array(Buffer.from(secret, 'hex')),
      'HKDF',
      false,
      ['deriveKey'],
    )
    const params = (label: string) => ({
      name: 'HKDF',
      hash: 'SHA-256',
      salt: bytes('rescueos-v1'),
      info: bytes(label),
    })
    this.key = root.then((k) =>
      crypto.subtle.deriveKey(params('seal'), k, { name: 'AES-GCM', length: 256 }, false, [
        'encrypt',
        'decrypt',
      ]),
    )
    this.mac = root.then((k) =>
      crypto.subtle.deriveKey(
        params('index'),
        k,
        { name: 'HMAC', hash: 'SHA-256', length: 256 },
        false,
        ['sign'],
      ),
    )
  }
  async digest(scope: string, value: string) {
    const sig = await crypto.subtle.sign(
      'HMAC',
      await this.mac,
      bytes(JSON.stringify([scope, value])),
    )
    return Buffer.from(sig).toString('hex')
  }
  async seal(scope: string, value: unknown) {
    const iv = crypto.getRandomValues(new Uint8Array(12))
    const cipher = await crypto.subtle.encrypt(
      { name: 'AES-GCM', iv, additionalData: bytes(scope) },
      await this.key,
      bytes(JSON.stringify(value)),
    )
    return Buffer.concat([iv, new Uint8Array(cipher)]).toString('base64url')
  }
  async open<T>(scope: string, value: string): Promise<T> {
    const data = new Uint8Array(Buffer.from(value, 'base64url'))
    const plain = await crypto.subtle.decrypt(
      { name: 'AES-GCM', iv: data.slice(0, 12), additionalData: bytes(scope) },
      await this.key,
      data.slice(12),
    )
    return JSON.parse(new TextDecoder().decode(plain)) as T
  }
}
