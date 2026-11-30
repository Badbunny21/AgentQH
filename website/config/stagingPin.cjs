'use strict';

/**
 * Trusted staging pin. This file is the approval source for the website build.
 *
 * The digest is SHA-256 of the synthetic publishable key
 * `sb_publishable_synthetic_local_validation_key`.
 * That key is not a credential for the hosted staging project. It exists so a
 * local production build can be checked without putting a real key in git.
 *
 * Before a staging deployment, replace `anonKeySha256` with the SHA-256 of the
 * approved staging publishable key and set `pinKind` to `reviewed-staging`.
 * Do not commit the key. Do not set the digest from the key supplied to the
 * same build command. `AGENTHQ_WEB_APPROVED_KEY_SHA256` is not read.
 */
module.exports = {
  origin: 'https://bdznqwdmwvbablnunhap.supabase.co',
  projectRef: 'bdznqwdmwvbablnunhap',
  anonKeySha256: '2e14ee296317613b8991d8488650901a80044e49b3ae31cea14068b7283c81a3',
  pinKind: 'synthetic-local-validation',
};
