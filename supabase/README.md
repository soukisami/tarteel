# قاعدة بيانات «حلقتي» (Supabase)

المشروع: `ncovurfsntechgehnshf` — طُبّقت الهجرات عبر Supabase MCP:
1. `accounts_links_tasks`: الجداول `profiles` و`links` و`tasks`، ومشغّل إنشاء الملف عند التسجيل، وقواعد RLS، والدوال `request_link` و`accept_link` و`set_task_ready`.
2. `private_is_linked`: نقل `is_linked` إلى المخطط `private` (لا يُستدعى من الواجهة).
3. `profiles_column_update`: المستخدم يعدّل اسمه ودوره فقط، والروابط لا تُنشأ ولا تُعدّل إلا عبر الدوال.
4. `multi_surah_meetings_realtime`: عمود `surahs int[]` للمهام بدل `surah` (مهمة لعدة سور)، وجدول `meetings` للمواعيد، وإضافة `tasks` و`links` و`meetings` إلى نشر Realtime للتحديث الحي.
5. `meetings_column_grants`: في المواعيد لا يُعدَّل إلا الوقت والمدة والسور والملاحظة والحالة (لا يُنقل موعد إلى طرف آخر).

الصلاحيات: كل مستخدم يرى ملفه وملفات من بينه وبينهم ربط؛ المهام يراها طرفاها، ويضعها ويقيّمها المعلّم المرتبط فقط،
والطالب يغيّر الحالة إلى «جاهز» عبر `set_task_ready` فقط.
المواعيد يضعها أيّ من الطرفين المرتبطين ويعدّلها كلاهما. التحديث الحي يمرّ عبر Realtime مع احترام RLS نفسها.
