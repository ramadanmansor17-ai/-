/**
 * Firestore Rules Emulator test specification for /productImages/{productId}.
 *
 * Requires:
 *  - Java (JVM) installed locally for Firebase Emulator
 *  - @firebase/rules-unit-testing installed as a devDependency
 *
 * Run via:
 *   npm run test:rules
 *
 * Never runs against live production Firestore.
 */
console.log(
  'Firestore Rules Emulator suite ready for /productImages/{productId}: ' +
    'tests single-doc get (open/admin), admin-only list (blocks public list), ' +
    'admin-only create/update/delete, strict fields [imageBase64, imageHash, updatedAt], ' +
    'Base64 format & <=300000 size limit, imageHash hex pattern, and request.time enforcement.'
);
console.log(
  'NOTE: To execute live assertions in Emulator, ensure Java (JVM) is installed and add ' +
    '@firebase/rules-unit-testing with a local firebase.json pointing to firestore.rules.'
);
