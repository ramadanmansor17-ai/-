# التقرير النهائي للمراجعة الشاملة واختبارات قواعد Firestore — المرحلة الأولى (Emran Mall / عمران مول)

> **الحالة:** مكتمل على مستوى التجهيز والفحص الثابت واختبارات الوحدة فقط. **لم يتم الانتقال إلى المرحلة الثانية**، و**لم يتم تعديل `firestore.rules` أو نشرها أو لمس قاعدة Firestore الحية**.

---

## 1. تأكيدات الالتزام بقيود المرحلة الأولى

- لا يوجد أي اتصال بقاعدة Firestore الحقيقية (`axial-respect-96t0w`).
- لا يوجد أي نشر (`deploy`) لقواعد `firestore.rules`.
- لم يتم تعديل ملف `firestore.rules` لإنجاح الاختبارات؛ الاختبارات مكتوبة وفق القواعد الفعلية كما هي.
- لم يتم تنفيذ أي ترحيل بيانات (`Migration`) أو حذف أو نقل لصور Base64.
- تم الاستغناء الكامل عن Firebase Storage وBlaze (لا توجد اعتماديات أو ملفات Storage).
- لم يتغير تصميم الموقع أو وظائفه أو بياناته.
- حزمة الاختبارات مهيّأة للعمل حصرياً على Firestore Emulator محلياً بالمشروع الوهمي: `demo-emran-mall-rules-test`.

---

## 2. بنية الاختبارات المجهّزة (`tests/firestoreRules.test.ts`)

تم إعداد اختبارات فعلية باستخدام `@firebase/rules-unit-testing` (`^6.0.0`) و`firebase-tools` (`^16.0.1`) عبر `firebase.json` محلي (`127.0.0.1:8080`, `singleProjectMode: true`, `rules: "firestore.rules"`).

تغطي الحزمة جميع مجموعات Firestore الاثنتي عشرة بالإضافة إلى فحوصات أمنية عامة (**13 مجموعة / 41 حالة `runCase`**):

| # | المجموعة | عدد الحالات (`runCase`) | حالة التنفيذ الفعلي |
|---|---|---|---|
| 1 | `settings` | 8 | NOT_EXECUTED (يتطلب Java/JVM) |
| 2 | `categories` | 4 | NOT_EXECUTED (يتطلب Java/JVM) |
| 3 | `products` | 5 | NOT_EXECUTED (يتطلب Java/JVM) |
| 4 | `productImages` | 5 | NOT_EXECUTED (يتطلب Java/JVM) |
| 5 | `flyers` | 2 | NOT_EXECUTED (يتطلب Java/JVM) |
| 6 | `admins` | 3 | NOT_EXECUTED (يتطلب Java/JVM) |
| 7 | `dailyVisits` | 2 | NOT_EXECUTED (يتطلب Java/JVM) |
| 8 | `searchStats` | 2 | NOT_EXECUTED (يتطلب Java/JVM) |
| 9 | `searchQueries` | 2 | NOT_EXECUTED (يتطلب Java/JVM) |
| 10 | `productSearches` | 2 | NOT_EXECUTED (يتطلب Java/JVM) |
| 11 | `securityLogs` | 2 | NOT_EXECUTED (يتطلب Java/JVM) |
| 12 | `adminVault` | 2 | NOT_EXECUTED (يتطلب Java/JVM) |
| 13 | `general` | 2 | NOT_EXECUTED (يتطلب Java/JVM) |
| **الإجمالي** | **13 مجموعة** | **41** | **0 مُنفّذ / 41 غير مُنفّذ** |

---

## 3. نتائج الفحوصات والاختبارات (تمييز واضح بين المُنفّذ وغير المُنفّذ)

### أ. فحوصات واختبارات نُفّذت فعلياً ونجحت
- `npm run build` (`vite build`): **PASS**
- `npx tsc --noEmit` (يشمل `tests/firestoreRules.test.ts`): **PASS** (0 أخطاء)
- `npm run lint:rules` (`eslint firestore.rules`): **PASS** (0 أخطاء / 0 تحذيرات)
- `npm run test:images` (`tsx tests/productImages.test.ts`): **PASS (11/11)**
- `npm run test:delta-sync` (`tsx tests/deltaSync.test.ts`): **PASS (16/16)**

### ب. اختبارات لم تُنفّذ فعلياً بسبب غياب Java/JVM في بيئة التنفيذ
- `npm run test:rules` (`firebase emulators:exec --project demo-emran-mall-rules-test --only firestore "tsx tests/firestoreRules.test.ts"`): **NOT_EXECUTED**
- **السبب الفعلي:** بيئة التنفيذ الحالية لا تحتوي على Java/JVM مثبت، لذلك تعذّر تشغيل Firestore Emulator وظهرت الرسالة التالية:
  ```text
  Error: Could not spawn java -version. Please make sure Java is installed and on your system PATH.
  ```
- **ملاحظة:** لم يُحتسب أي اختبار من اختبارات Emulator الـ 41 على أنه `PASS`.

### ج. كيفية تشغيل اختبارات Emulator محلياً
على جهاز يحتوي على **Java 11+** وNode.js/npm أو Bun:
```bash
npm install
npm run test:rules
```
أو عبر `bun`:
```bash
bun install
bun run test:rules
```

---

## 4. تقرير الملاحظات الأمنية وجودة القواعد في `firestore.rules` (تقرير فقط — بدون تعديل)

لم يتم إجراء أي تعديل على `firestore.rules`، وفيما يلي الملاحظات المكتشفة أثناء المراجعة بانتظار موافقتك الصريحة قبل أي إصلاح:

1. **تحقق جزئي من عناصر المصفوفات** (`isOptionalStringList` السطر 64 و`isValidRecoveryHashList` السطر 596): تتحقق القاعدة من العنصر الأول `[0]` وطول المصفوفة (`size() <= maxSize`) فقط، ولا تفحص بقية العناصر `[1..N]`.
2. **اتساق حقول صور المنتجات** (`isValidProduct` السطر 208): تسمح القواعد بقيمة `imageUrl: ""` حتى عند عدم وجود `imageRef`، ولا تلزم بوجود `imageHash` عند وجود `imageRef` (أو العكس)، ولا تلزم بتفريغ `imageUrl` عند ضبط `imageRef`.
3. **قابلية تضخيم الكتابات العامة على مجموعات الإحصاءات دون مصادقة**:
   - `dailyVisits` (السطر 432) و`searchStats` (السطر 474): تقبلان أي مفتاح تاريخ بصيغة `YYYY-MM-DD` (ماضٍ أو مستقبل) دون التحقق من مطابقته لتاريخ الخادم الحالي، ولا يوجد App Check أو حد معدل داخل القواعد.
   - `searchQueries` (السطر 510): تسمح بإنشاء عدد غير محدود من مستندات `queryId` دون ربط المعرّف ببصمة (`hash`) نص البحث.
   - `productSearches` (السطر 541): لا تتحقق من وجود المنتج الفعلي عبر `exists(/databases/$(database)/documents/products/$(productId))`.
4. **عدم التحقق من بصمة Base64 على مستوى الخادم** (`productImages` السطر 201 و371): لا تستطيع قواعد Firestore حساب بصمة `imageBase64`، لذا تقتصر على فحص الصيغة والحجم وصيغة `imageHash` السداسية عشرية، بينما يقع التحقق الفعلي من تطابق البصمة على العميل في `src/lib/productImages.ts`.
5. **صلاحية المشرف الثانوي الجانبية** (`isAdmin()` السطر 40): أي مستخدم مدرج في `/admins/{uid}` يمكنه إنشاء أو حذف مستندات مشرفين آخرين في `/admins/{uid}` (لكنه لا يملك الوصول إلى `/adminVault/config` المحصورة بـ `isOwnerAdmin()`).
6. **عدم التحقق من وجود `categoryId` في `flyers`** (السطر 392): بخلاف `products` التي تفرض `existsAfter` على القسم المرتبط.
7. **تخزين `vaultKeyHex` داخل `/adminVault/config`** (السطر 612 و618): يوجد مفتاح التشفير بجانب `twoFactorSecretEnc` في نفس المستند؛ رغم أنه محصور تماماً بصلاحية `isOwnerAdmin()`، يُوصى بمراعاة فصل المفاتيح كدفاع إضافي (Defense-in-Depth).
8. **عدم مقارنة `oldPrice` مع `price`** في `products` (السطر 208–216): تتحقق القواعد فقط أن كليهما ضمن `[0, 1000000]` دون فرض `oldPrice >= price`.
9. **`securityLogs`** (السطر 566): غير قابلة للتعديل أو الحذف (`update, delete: if false`) وتتحقق من `actorEmail.lower() == auth.token.email.lower()`، لكنها لا تفرض ربطاً صارماً بين نوع الفئة (`category`) وقيمة الإجراء (`action`).

---

## 5. ملخص تنفيذ اختبارات قواعد Firestore

```text
RULES_SUMMARY:
TOTAL=41
PASSED=0
FAILED=0
NOT_EXECUTED=41
```
