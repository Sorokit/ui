# Emergency recovery codes

If your wallet extension breaks or is removed, a recovery code gets you back to
your account in this app so you can finish recovering it. Create one **while
your wallet still works**.

## What a recovery code is (and isn't)

- A one-time, 16-character code (for example `ABCD-EFGH-JKLM-NPQR`) tied to the
  account address that was connected when you created it.
- **Time-limited.** You choose 1 hour, 24 hours or 7 days, up to 30 days at
  most. After that the code stops working.
- **Single use.** Redeeming it deletes it. Creating a new code replaces the
  old one.
- **Not a key.** It can't sign transactions or move funds. Your funds stay
  protected by your secret key, your recovery phrase, or your account's
  co-signers.

## How it's stored

Only a salted SHA-256 hash of the code, the account address and the expiry time
are saved, in this browser's `localStorage` under `sorokit-recovery-code`. The
code itself is shown once and never stored. A code only works in the browser
where it was created. Clearing site data removes it.

## Creating a code

1. Connect your wallet and open **Recovery**.
2. Under **Emergency Recovery Code**, choose how long it should stay valid.
3. Click **Generate recovery code**.
4. Copy the code and save it somewhere safe, such as a password manager or on
   paper. It won't be shown again.

## Recovering access

1. Open **Recovery** in the same browser. You don't need a wallet connection.
2. Enter the code under **Recovery code** and click **Recover access**.
3. If the code is valid, the app shows the account it was created for. Then:
   - reinstall your wallet extension (or install another Stellar wallet) and
     import your recovery phrase or secret key, **or**
   - if you lost the key, follow the co-signer steps in **How to recover your
     account**: add a new signer, then remove the lost key.
4. Once your wallet works again, create a new recovery code.

If the app says the code has **expired** or **isn't valid**, use your recovery
phrase or your co-signers to recover instead.

## API

`src/lib/recovery-code.ts` exports these functions:

- `generateRecoveryCode(address, { ttlMs })`
- `redeemRecoveryCode(code)`, which resolves to
  `{ status: "ok" | "expired" | "invalid" | "none" }`
- `getActiveRecoveryCode()`
- `clearRecoveryCode()`
