'use strict';

/**
 * Trusted staging pin. This file is the approval source for the website build.
 *
 * anonKeySha256 is the SHA-256 of the staging project's publishable key.
 * The key is not stored here. pinKind reviewed-staging records that this
 * digest was taken from the staging project API settings, not from a value
 * supplied to the build. Do not commit the key.
 * AGENTHQ_WEB_APPROVED_KEY_SHA256 is not read.
 */
module.exports = {
  origin: 'https://bdznqwdmwvbablnunhap.supabase.co',
  projectRef: 'bdznqwdmwvbablnunhap',
  anonKeySha256: '15d7c6ec109d878cf7483a5a848ec87a6a3c19924bed65bb3797390ea14bda8c',
  pinKind: 'reviewed-staging',
};
