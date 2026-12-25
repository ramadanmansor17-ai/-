# التقرير المصحّح للاختبارات الأمنية الإضافية لقواعد Firestore — Emran Mall

> **ملاحظة حاسمة:** نجاح أو سماح عملية في Firestore **لا يُعدّ دليلاً على أنها آمنة**. يفصل هذا التقرير صراحةً بين:
> 1. **سلوك القواعد** (`ALLOW` / `DENY`).
> 2. **التقييم الأمني** (`SECURE` سلوك آمن فعلياً، أو `RULE_BEHAVIOR_ONLY` مسموح بالقواعد الحالية دون اعتباره ضمانة أمنية، أو `SECURITY_GAP` مشكلة أمنية).
> 3. **حالة التنفيذ الفعلي** (`NOT_EXECUTED` لعدم وجود Java/JVM في بيئة التنفيذ).

---

## الملخص العددي المصحّح

### أ. خط الأساس السابق (38 حالة قبل الإضافات الجديدة)
```text
TOTAL=38
EXPECTED_PASS=22
EXPECTED_SECURITY_GAP=16
NOT_EXECUTED=38
```

### ب. الحزمة الحالية بعد الإضافات (`analytics-8` لعداد `dailyVisits` و`analytics-9` للتاريخ المستحيل على `dailyVisits`)
```text
ADDITIONAL_RULES_TESTS:
- TOTAL: 40
- EXECUTED_PASSED: 0
- EXECUTED_FAILED: 0
- NOT_EXECUTED: 40
- STATIC_EXPECTED_SECURE: 20
- STATIC_EXPECTED_RULE_BEHAVIOR_ONLY: 2   (prices-2, prices-3 — مسموح بالقواعد، ليس ضمانة أمنية)
- STATIC_EXPECTED_PASS_COMBINED: 22       (20 SECURE + 2 RULE_BEHAVIOR_ONLY)
- STATIC_EXPECTED_SECURITY_GAP: 18        (16 السابقة + analytics-8 + analytics-9)
```

---

## أمر التشغيل الفعلي على جهازك (مع Java 11+)

```bash
npx firebase emulators:exec --project demo-emran-mall-security-audit --only firestore "tsx tests/firestoreRulesSecurityAudit.test.ts"
```

---

## تفاصيل الاختبارات الـ 40 (مع فصل السلوك عن الأمان عن التنفيذ)

### 1. صلاحيات إدارة المشرفين (`/admins/{uid}`)
| ID | الاختبار | سلوك القواعد المتوقع | التقييم الأمني | حالة التنفيذ | السطر في `firestore.rules` | السبب |
|---|---|---|---|---|---|---|
| `admins-1` | المالك يستطيع إضافة مشرف | `ALLOW` | `SECURE` | `NOT_EXECUTED` | L40-45, L420-425 | المالك الموثق فقط هو المقصود بهذه الصلاحية. |
| `admins-2` | المشرف الثانوي لا يستطيع إضافة مشرف | `ALLOW` | **`SECURITY_GAP`** | `NOT_EXECUTED` | L40-45, L420-425 | `allow create` يستخدم `isAdmin()` بدل `isOwnerAdmin()`. |
| `admins-3` | المشرف الثانوي لا يستطيع حذف مشرف | `ALLOW` | **`SECURITY_GAP`** | `NOT_EXECUTED` | L40-45, L428 | `allow delete` يستخدم `isAdmin()` بدل `isOwnerAdmin()`. |
| `admins-4` | المستخدم غير الموثق لا يستطيع إدارة المشرفين | `DENY` | `SECURE` | `NOT_EXECUTED` | L416-429 | `isVerifiedUser()` إلزامية، و`list/update` مغلقة بـ `false`. |

### 2. أكواد الاسترداد (`adminVault.recoveryCodeHashes`)
| ID | الاختبار | سلوك القواعد المتوقع | التقييم الأمني | حالة التنفيذ | السطر في `firestore.rules` | السبب |
|---|---|---|---|---|---|---|
| `recovery-1` | قائمة جميع عناصرها صحيحة | `ALLOW` | `SECURE` | `NOT_EXECUTED` | L596-600, L610 | صيغة `scrypt:<64hex>:<128hex>` صالحة والطول `<= 12`. |
| `recovery-2` | أول عنصر صحيح والثاني غير صالح | `ALLOW` | **`SECURITY_GAP`** | `NOT_EXECUTED` | L596-600 | `isValidRecoveryHashList` تفحص `list[0]` فقط. |
| `recovery-3` | أول عنصر صحيح والأخير غير صالح | `ALLOW` | **`SECURITY_GAP`** | `NOT_EXECUTED` | L596-600 | العناصر `[1..N]` غير مفحوصة. |
| `recovery-4` | عنصر أول فارغ `[""]` | `DENY` | `SECURE` | `NOT_EXECUTED` | L599 | يرفضه regex على `list[0]`. |
| `recovery-5` | عنصر فارغ بعد الأول `[A, ""]` | `ALLOW` | **`SECURITY_GAP`** | `NOT_EXECUTED` | L596-600 | الفحص مقتصر على `list[0]`. |
| `recovery-6` | عناصر مكررة `[A, A]` | `ALLOW` | **`SECURITY_GAP`** | `NOT_EXECUTED` | L596-600 | لا يوجد تحقق من عدم التكرار. |
| `recovery-7` | قائمة تتجاوز الحد (`13 > 12`) | `DENY` | `SECURE` | `NOT_EXECUTED` | L598 | مرفوضة بشرط `list.size() <= 12`. |

### 3. إحصاءات الزيارات والبحث (`dailyVisits` و`searchStats`)
| ID | الاختبار | سلوك القواعد المتوقع | التقييم الأمني | حالة التنفيذ | السطر في `firestore.rules` | السبب |
|---|---|---|---|---|---|---|
| `analytics-1` | تاريخ اليوم (إنشاء وتحديث `+1`) | `ALLOW` | `SECURE` | `NOT_EXECUTED` | L14-16, L438-456, L478-504 | تاريخ اليوم مع زيادة `+1` و`request.time`. |
| `analytics-2` | تاريخ الأمس | `ALLOW` | **`SECURITY_GAP`** | `NOT_EXECUTED` | L14-16, L438, L478 | لا تُقارن `dateKey` مع `request.time`. |
| `analytics-3` | تاريخ المستقبل (`2099-01-01`) | `ALLOW` | **`SECURITY_GAP`** | `NOT_EXECUTED` | L14-16, L438, L478 | أي مفتاح `YYYY-MM-DD` مقبول. |
| `analytics-4` | تاريخ غير صحيح تقويمياً (`2026-02-31`) على `searchStats` | `ALLOW` | **`SECURITY_GAP`** | `NOT_EXECUTED` | L14-16, L478 | regex يفحص الأرقام فقط دون صلاحية التقويم. |
| `analytics-5` | زيادات غير مسموحة (`+2`، إنقاص، قناتان معاً) | `DENY` | `SECURE` | `NOT_EXECUTED` | L444, L454, L482-486, L493-502 | القواعد ترفض القفزات غير المسموحة. |
| `analytics-6` | حدود القيم عند إنشاء `searchStats` (`-1`, `2`) | `DENY` | `SECURE` | `NOT_EXECUTED` | L462-464, L482-486 | `create` يطبق `isValidChannelCounter` و`<= 1`. |
| `analytics-7` | تجاوز سقف `searchStats` (`100000000 → 100000001` بعد تهيئة الوثيقة بـ `withSecurityRulesDisabled`) | `ALLOW` | **`SECURITY_GAP`** | `NOT_EXECUTED` | L462-468, L490-504 | `allow update` يستدعي `isValidSearchStatsIncrement` فقط ولا يستدعي `isValidChannelCounter(newVal)`. |
| `analytics-8` | *(جديد)* تجاوز أي حد أعلى لعداد `dailyVisits` (`100000000 → 100000001` بعد تهيئة الوثيقة بـ `withSecurityRulesDisabled`) | `ALLOW` | **`SECURITY_GAP`** | `NOT_EXECUTED` | L449-456 | قاعدة تحديث `dailyVisits` تتحقق من `count == existing().count + 1` فقط دون أي حد أعلى. |
| `analytics-9` | *(جديد)* تاريخ غير صحيح تقويمياً (`2026-02-31`) على `dailyVisits` | `ALLOW` | **`SECURITY_GAP`** | `NOT_EXECUTED` | L14-16, L438-446 | regex يفحص الأرقام فقط دون صلاحية التقويم. |

### 4. إحصاءات البحث عن المنتجات (`productSearches`)
| ID | الاختبار | سلوك القواعد المتوقع | التقييم الأمني | حالة التنفيذ | السطر في `firestore.rules` | السبب |
|---|---|---|---|---|---|---|
| `prodsearch-1` | منتج موجود | `ALLOW` | `SECURE` | `NOT_EXECUTED` | L545-560 | مسموح بزيادة `+1` لمنتج موجود. |
| `prodsearch-2` | منتج غير موجود | `ALLOW` | **`SECURITY_GAP`** | `NOT_EXECUTED` | L545-552 | لا يوجد `exists(/products/$(productId))`. |
| `prodsearch-3` | حقل `productId` فارغ | `DENY` | `SECURE` | `NOT_EXECUTED` | L10-12, L548 | مرفوض عبر المطابقة و`isValidId`. |
| `prodsearch-4` | معرف منتج غير صالح | `DENY` | `SECURE` | `NOT_EXECUTED` | L10-12, L545 | مرفوض عبر `isValidId`. |
| `prodsearch-5` | منتج محذوف | `ALLOW` | **`SECURITY_GAP`** | `NOT_EXECUTED` | L545-560 | غياب فحص وجود المنتج في `/products`. |

### 5. `adminVault` والتشفير
| ID | الاختبار | سلوك القواعد المتوقع | التقييم الأمني | حالة التنفيذ | السطر في `firestore.rules` | السبب |
|---|---|---|---|---|---|---|
| `vault-1` | صلاحيات المالك (`get/update` فقط، `list/delete` ممنوع) | `ALLOW`/`DENY` | `SECURE` | `NOT_EXECUTED` | L592-594, L618-646 | محصور بالمالك مع إغلاق `list` و`delete`. |
| `vault-2` | منع المشرف الثانوي والمستخدم العادي | `DENY` | `SECURE` | `NOT_EXECUTED` | L592-594, L618-646 | محصور بـ `isOwnerAdmin()`. |
| `vault-3` | منع غير المصادق وغير موثق البريد | `DENY` | `SECURE` | `NOT_EXECUTED` | L30-32, L592-594 | `isVerifiedUser()` إلزامية. |
| `vault-4` | تخزين `vaultKeyHex` بجانب `twoFactorSecretEnc` (مع رفض الصيغة الخاطئة) | `ALLOW` (للتجاور) / `DENY` (لصيغة خاطئة) | **`SECURITY_GAP`** | `NOT_EXECUTED` | L609, L612 | السماح بوضع المفتاح مع النص المشفر في نفس المستند مشكلة تصميمية تستوجب مراجعة تشفير منفصلة. |
| `vault-5` | `twoFactorSecretEnc` يقبل نصاً عادياً غير مشفر | `ALLOW` | **`SECURITY_GAP`** | `NOT_EXECUTED` | L609 | يفحص الطول (`<= 1024`) فقط دون صيغة `iv:tag:ciphertext`. |
| `vault-6` | رفض `twoFactorSecretEnc` بطول `> 1024` | `DENY` | `SECURE` | `NOT_EXECUTED` | L609 | مرفوض بشرط `size() <= 1024`. |

### 6. الأسعار (`products.price` و`oldPrice`)
| ID | الاختبار | سلوك القواعد المتوقع | التقييم الأمني | حالة التنفيذ | السطر في `firestore.rules` | السبب |
|---|---|---|---|---|---|---|
| `prices-1` | `oldPrice > price` | `ALLOW` | `SECURE` | `NOT_EXECUTED` | L56-58, L215-216 | قيم رقمية صحيحة ضمن `[0, 1000000]`. |
| `prices-2` | `oldPrice < price` | `ALLOW` | `RULE_BEHAVIOR_ONLY` | `NOT_EXECUTED` | L56-58, L215-216 | مسموح بالقواعد لعدم وجود شرط تجاري `oldPrice >= price`؛ لا يُحسب كضمانة أمنية. |
| `prices-3` | `oldPrice == price` | `ALLOW` | `RULE_BEHAVIOR_ONLY` | `NOT_EXECUTED` | L56-58, L215-216 | مسموح بالقواعد لعدم وجود شرط تجاري `oldPrice > price`؛ لا يُحسب كضمانة أمنية. |
| `prices-4` | أسعار سالبة / غير رقمية / `> 1000000` | `DENY` | `SECURE` | `NOT_EXECUTED` | L56-58, L215-216 | مرفوضة عبر فحص النوع والنطاق. |

### 7. أقسام المجلات (`flyers.categoryId`)
| ID | الاختبار | سلوك القواعد المتوقع | التقييم الأمني | حالة التنفيذ | السطر في `firestore.rules` | السبب |
|---|---|---|---|---|---|---|
| `flyers-1` | قسم موجود | `ALLOW` | `SECURE` | `NOT_EXECUTED` | L250, L396-401 | `categoryId` صالح والقسم موجود. |
| `flyers-2` | قسم غير موجود | `ALLOW` | **`SECURITY_GAP`** | `NOT_EXECUTED` | L250, L396-401 | غياب `existsAfter(/categories/...)` عند الإنشاء (بعكس `products` L345). |
| `flyers-3` | `categoryId` فارغ | `DENY` | `SECURE` | `NOT_EXECUTED` | L10-12, L250 | مرفوض عبر `isValidId`. |
| `flyers-4` | `categoryId` بصيغة غير صحيحة | `DENY` | `SECURE` | `NOT_EXECUTED` | L10-12, L250 | مرفوض عبر `isValidId`. |
| `flyers-5` | تغيير القسم إلى قسم غير موجود | `ALLOW` | **`SECURITY_GAP`** | `NOT_EXECUTED` | L250, L403-410 | غياب `existsAfter(/categories/...)` عند التحديث (بعكس `products` L362). |

---

## الملفات التي تغيّرت والتأكيدات

- **الملفات المُحدّثة فقط:**
  - `tests/firestoreRulesSecurityAudit.test.ts`
  - `ADDITIONAL_RULES_AUDIT_REPORT.md`
- **خطأ بيئة التشغيل:** تعذّر تشغيل Emulator لعدم وجود Java/JVM (`Error: Could not spawn java -version.`).
- **تأكيدات:** لم يتم تعديل `firestore.rules` أو ملفات الموقع أو الخادم أو `package.json` أو `tests/firestoreRules.test.ts`، ولم يتم الاتصال بقاعدة الإنتاج أو نشر أي شيء.
