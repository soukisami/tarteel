# قاعدة بيانات «حلقتي» (Supabase)

المشروع: `ncovurfsntechgehnshf` — طُبّقت الهجرات عبر Supabase MCP:
1. `accounts_links_tasks`: الجداول `profiles` و`links` و`tasks`، ومشغّل إنشاء الملف عند التسجيل، وقواعد RLS، والدوال `request_link` و`accept_link` و`set_task_ready`.
2. `private_is_linked`: نقل `is_linked` إلى المخطط `private` (لا يُستدعى من الواجهة).
3. `profiles_column_update`: المستخدم يعدّل اسمه ودوره فقط، والروابط لا تُنشأ ولا تُعدّل إلا عبر الدوال.
4. `multi_surah_meetings_realtime`: عمود `surahs int[]` للمهام بدل `surah` (مهمة لعدة سور)، وجدول `meetings` للمواعيد، وإضافة `tasks` و`links` و`meetings` إلى نشر Realtime للتحديث الحي.
5. `meetings_column_grants`: في المواعيد لا يُعدَّل إلا الوقت والمدة والسور والملاحظة والحالة (لا يُنقل موعد إلى طرف آخر).
6. `tasks_redo_count`: عدد مرات إعادة المهمة للمراجعة (`redo_count`) يحسبه مشغّل في الخادم، ويُعرض في «التقدّم».
7. `shared_notes`: جدول `notes` للملاحظات التي يشاركها الطالب (اختياريًا لكل ملاحظة): يراها المعلّم المرتبط ولا يعدّلها، ويردّ عبر `reply_note` فقط.
8. `cloud_boards` (+ `cloud_boards_tweaks` و`board_items_owner_delete`): السبورات في الحساب — `board_items` (عنصر لكل صف، والدمج في الخادم عبر `board_push`: الأحدث يغلب لكل عنصر)، و`board_snaps` للنسخ، وحاوية تخزين خاصة `board-audio` للتسجيلات (المسار `<صاحب السبورة>/<رمز التسجيل>`، ١٥ م.ب. حدًّا، صوت فقط). الصلاحية `private.board_access(owner)`: صاحب السبورة أو من بينه وبينه ربط مقبول. `board_items` في نشر Realtime ليصل التحديث إن تعذّر الاتصال المباشر.
9. `board_spaces_private_presence_delete_me`: عمود `space` في `board_items` و`board_snaps` (٠ = سبورة الحلقة، أو رقم الربط = السبورة الخاصة) والصلاحية `private.board_access2(owner, space)`، و`board_push(owner, n, items, sp)`؛ و`links.board_secret` رمز الغرفة المباشرة الخاصة؛ وتسجيلات السبورة الخاصة في `<المعلّم>/p<رقم الربط>/…`؛ ومشغّل يحذف السبورة الخاصة عند إلغاء الربط؛ وسياسة قناة الحضور الخاصة؛ و`delete_me()` لحذف الحساب.

الصلاحيات: كل مستخدم يرى ملفه وملفات من بينه وبينهم ربط؛ المهام يراها طرفاها، ويضعها ويقيّمها المعلّم المرتبط فقط،
والطالب يغيّر الحالة إلى «جاهز» عبر `set_task_ready` فقط.
المواعيد يضعها أيّ من الطرفين المرتبطين ويعدّلها كلاهما. التحديث الحي يمرّ عبر Realtime مع احترام RLS نفسها. «من المتصل الآن» يستعمل Realtime Presence في قناة **خاصة** (`private: true`) باسم رمز سبورات المعلّم، وسياسة على `realtime.messages` (`private.presence_ok`) لا تُدخلها إلا المعلّم وطلابه المرتبطين.
