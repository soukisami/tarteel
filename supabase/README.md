# قاعدة بيانات «حلقتي» (Supabase)

المشروع: `ncovurfsntechgehnshf` — طُبّقت الهجرات عبر Supabase MCP:
1. `accounts_links_tasks`: الجداول `profiles` و`links` و`tasks`، ومشغّل إنشاء الملف عند التسجيل، وقواعد RLS، والدوال `request_link` و`accept_link` و`set_task_ready`.
2. `private_is_linked`: نقل `is_linked` إلى المخطط `private` (لا يُستدعى من الواجهة).
3. `profiles_column_update`: المستخدم يعدّل اسمه ودوره فقط، والروابط لا تُنشأ ولا تُعدّل إلا عبر الدوال.

الصلاحيات: كل مستخدم يرى ملفه وملفات من بينه وبينهم ربط؛ المهام يراها طرفاها، ويضعها ويقيّمها المعلّم المرتبط فقط،
والطالب يغيّر الحالة إلى «جاهز» عبر `set_task_ready` فقط.
