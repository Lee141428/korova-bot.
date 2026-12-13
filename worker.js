const TELEGRAM_API = "https://api.telegram.org/bot";

async function callTelegram(token, method, payload) {
  const res = await fetch(`${TELEGRAM_API}${token}/${method}`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload),
  });
  return res.json();
}

// Функция для меню (принимает строку ролей)
function mainMenu(rolesStr) {
  const roles = rolesStr ? rolesStr.split(',') : [];
  let rows = [];
  
  if (roles.includes('Управляющий') || roles.includes('Админ')) {
    rows = [
      [{ text: "📅 Расписание" }, { text: "👥 Сотрудники" }],
      [{ text: "🎭 Мероприятия" }, { text: "📅 Распределение" }],
      [{ text: "💰 Зарплаты" }, { text: "⚙️ Настройки" }],
      [{ text: "⏱ Смена" }, { text: "💵 Моя ЗП" }]
    ];
  } else if (roles.includes('Ивент') || roles.includes('Ст.Аниматор') || roles.includes('Ст.Официант')) {
    rows = [
      [{ text: "📅 Распределение" }, { text: "🎭 Мои задачи" }],
      [{ text: "🗓 Моя занятость" }, { text: "⏱ Смена" }],
      [{ text: "💵 Моя ЗП" }]
    ];
  } else {
    rows = [
      [{ text: "🎭 Мои задачи" }],
      [{ text: "🗓 Моя занятость" }, { text: "⏱ Смена" }],
      [{ text: "💵 Моя ЗП" }]
    ];
  }
  return { keyboard: rows, resize_keyboard: true };
}

function eventsMenu() {
  return { keyboard: [
    [{ text: "➕ Добавить программу" }, { text: "➕ Добавить гостя" }],
    [{ text: "📋 Список гостей" }, { text: "↩️ В меню" }]
  ], resize_keyboard: true };
}

function cancelMenu() {
  return { keyboard: [[{ text: "❌ Отмена" }]], resize_keyboard: true };
}

export default {
  async fetch(request, env, ctx) {
    if (request.method !== "POST") return new Response("Bot is running");
    try {
      const update = await request.json();
      const token = env.BOT_TOKEN;

      if (update.message) {
        const msg = update.message;
        const chatId = msg.chat.id;
        const userId = msg.from.id;
        const text = msg.text ? msg.text.trim() : "";
        if (!text) return new Response("OK");

        let user = await env.DB.prepare("SELECT * FROM users WHERE tg_id = ?").bind(userId).first();

        if (text === "/start") {
          await env.DB.prepare("UPDATE users SET state = NULL WHERE tg_id = ?").bind(userId).run();
          if (!user) {
            const countRes = await env.DB.prepare("SELECT COUNT(*) as count FROM users").first();
            if (countRes.count === 0) {
              await env.DB.prepare("INSERT INTO users (tg_id, name, roles, is_confirmed) VALUES (?, ?, ?, ?)")
                .bind(userId, msg.from.first_name, 'Управляющий', 1).run();
              await callTelegram(token, "sendMessage", { chat_id: chatId, text: "👑 Вы первый! Роль: Управляющий.", reply_markup: mainMenu('Управляющий') });
            } else {
              await callTelegram(token, "sendMessage", { chat_id: chatId, text: "Введите код регистрации:" });
            }
          } else if (user.is_confirmed === 0) {
            await callTelegram(token, "sendMessage", { chat_id: chatId, text: "Ожидайте подтверждения." });
          } else {
            await callTelegram(token, "sendMessage", { chat_id: chatId, text: `С возвращением, ${user.name}!\nРоли: ${user.roles}`, reply_markup: mainMenu(user.roles) });
          }
          return new Response("OK");
        }

        if (!user && text === "KOROVA2024") {
          await env.DB.prepare("INSERT INTO users (tg_id, name, roles, is_confirmed) VALUES (?, ?, ?, ?)")
            .bind(userId, msg.from.first_name, 'Ожидает', 0).run();
          await callTelegram(token, "sendMessage", { chat_id: chatId, text: "✅ Код принят! Ждите подтверждения." });
          return new Response("OK");
        }

        if (!user || user.is_confirmed === 0) return new Response("OK");

        if (text === "❌ Отмена") {
          await env.DB.prepare("UPDATE users SET state = NULL WHERE tg_id = ?").bind(userId).run();
          await callTelegram(token, "sendMessage", { chat_id: chatId, text: "Отменено.", reply_markup: mainMenu(user.roles) });
          return new Response("OK");
        }

        // --- СОСТОЯНИЯ ВВОДА ---
        if (user.state) {
          // Добавление программы
          if (user.state === "add_prog_name") {
            await env.DB.prepare("UPDATE users SET state = 'add_prog_dur' WHERE tg_id = ?").bind(userId).run();
            await env.DB.prepare("INSERT INTO programs (name) VALUES (?)").bind(text).run();
            await callTelegram(token, "sendMessage", { chat_id: chatId, text: "Введите длительность (мин):", reply_markup: cancelMenu() });
            return new Response("OK");
          }
          if (user.state === "add_prog_dur") {
            const prog = await env.DB.prepare("SELECT id FROM programs ORDER BY id DESC LIMIT 1").first();
            await env.DB.prepare("UPDATE programs SET duration = ? WHERE id = ?").bind(parseInt(text), prog.id).run();
            await env.DB.prepare("UPDATE users SET state = NULL WHERE tg_id = ?").bind(userId).run();
            await callTelegram(token, "sendMessage", { chat_id: chatId, text: "✅ Программа добавлена!", reply_markup: eventsMenu() });
            return new Response("OK");
          }
          // Добавление гостя
          if (user.state === "add_guest_name") {
            await env.DB.prepare("UPDATE users SET state = 'add_guest_age' WHERE tg_id = ?").bind(userId).run();
            await env.DB.prepare("UPDATE users SET name = ? WHERE tg_id = ?").bind(text, userId).run();
            await callTelegram(token, "sendMessage", { chat_id: chatId, text: "Введите возраст ребенка:", reply_markup: cancelMenu() });
            return new Response("OK");
          }
          if (user.state === "add_guest_age") {
            await env.DB.prepare("UPDATE users SET state = 'add_guest_date' WHERE tg_id = ?").bind(userId).run();
            await env.DB.prepare("INSERT INTO events (child_name, child_age) VALUES (?, ?)").bind(user.name, parseInt(text)).run();
            await callTelegram(token, "sendMessage", { chat_id: chatId, text: "Введите дату (ГГГГ-ММ-ДД):", reply_markup: cancelMenu() });
            return new Response("OK");
          }
          if (user.state === "add_guest_date") {
            await env.DB.prepare("UPDATE users SET state = 'add_guest_time' WHERE tg_id = ?").bind(userId).run();
            const ev = await env.DB.prepare("SELECT id FROM events ORDER BY id DESC LIMIT 1").first();
            await env.DB.prepare("UPDATE events SET date = ? WHERE id = ?").bind(text, ev.id).run();
            await callTelegram(token, "sendMessage", { chat_id: chatId, text: "Введите время (например, 12:00):", reply_markup: cancelMenu() });
            return new Response("OK");
          }
          if (user.state === "add_guest_time") {
            await env.DB.prepare("UPDATE users SET state = NULL WHERE tg_id = ?").bind(userId).run();
            const ev = await env.DB.prepare("SELECT id FROM events ORDER BY id DESC LIMIT 1").first();
            await env.DB.prepare("UPDATE events SET time_start = ? WHERE id = ?").bind(text, ev.id).run();
            const progs = await env.DB.prepare("SELECT * FROM programs").all();
            if (progs.results.length === 0) {
              await callTelegram(token, "sendMessage", { chat_id: chatId, text: "Нет программ.", reply_markup: eventsMenu() });
            } else {
              const kb = progs.results.map(p => [{ text: p.name, callback_data: `setprog_${ev.id}_${p.id}` }]);
              await callTelegram(token, "sendMessage", { chat_id: chatId, text: "Выберите программу:", reply_markup: { inline_keyboard: kb } });
            }
            return new Response("OK");
          }
          // Ставки
          if (user.state === "set_rate_role") {
            await env.DB.prepare("UPDATE users SET state = 'set_rate_value' WHERE tg_id = ?").bind(userId).run();
            await env.DB.prepare("UPDATE users SET name = ? WHERE tg_id = ?").bind(text, userId).run();
            await callTelegram(token, "sendMessage", { chat_id: chatId, text: "Введите ставку в час (в рублях):", reply_markup: cancelMenu() });
            return new Response("OK");
          }
          if (user.state === "set_rate_value") {
            await env.DB.prepare("UPDATE users SET state = NULL WHERE tg_id = ?").bind(userId).run();
            await env.DB.prepare("INSERT OR REPLACE INTO rates (role, rate_per_hour) VALUES (?, ?)").bind(user.name, parseFloat(text)).run();
            await callTelegram(token, "sendMessage", { chat_id: chatId, text: `✅ Ставка установлена: ${text} руб/час.`, reply_markup: mainMenu(user.roles) });
            return new Response("OK");
          }
          // Занятость (дата, время)
          if (user.state === "unavail_date") {
            await env.DB.prepare("UPDATE users SET state = 'unavail_time' WHERE tg_id = ?").bind(userId).run();
            await env.DB.prepare("UPDATE users SET name = ? WHERE tg_id = ?").bind(text, userId).run(); // временно храним дату
            await callTelegram(token, "sendMessage", { chat_id: chatId, text: "Введите время (например, 14:00-18:00 или Весь день):", reply_markup: cancelMenu() });
            return new Response("OK");
          }
          if (user.state === "unavail_time") {
            await env.DB.prepare("UPDATE users SET state = NULL WHERE tg_id = ?").bind(userId).run();
            await env.DB.prepare("INSERT INTO unavailability (staff_id, date, time_start, time_end) VALUES (?, ?, ?, ?)").bind(userId, user.name, text, "-").run();
            await callTelegram(token, "sendMessage", { chat_id: chatId, text: `✅ Отмечено: ${user.name} вы не можете (${text}).`, reply_markup: mainMenu(user.roles) });
            return new Response("OK");
          }
        }

        // --- МЕНЮ ---
        if (text === "↩️ В меню") {
          await callTelegram(token, "sendMessage", { chat_id: chatId, text: "Главное меню:", reply_markup: mainMenu(user.roles) });
          return new Response("OK");
        }

        // --- СОТРУДНИКИ ---
if (text === "👥 Сотрудники" && (user.roles.includes("Управляющий") || user.roles.includes("Админ"))) {
  const pending = await env.DB.prepare("SELECT * FROM users WHERE is_confirmed = 0").all();
  if (pending.results.length === 0) {
    await callTelegram(token, "sendMessage", { chat_id: chatId, text: "Нет новых заявок на подтверждение." });
  } else {
    const keyboard = pending.results.map(u => [{ text: u.name, callback_data: `approve_${u.tg_id}` }]);
    await callTelegram(token, "sendMessage", { chat_id: chatId, text: "Выберите сотрудника для назначения ролей:", reply_markup: { inline_keyboard: keyboard } });
  }
  return new Response("OK");
}

        if (text === "🎭 Мероприятия" && (user.roles.includes("Управляющий") || user.roles.includes("Админ"))) {
          await callTelegram(token, "sendMessage", { chat_id: chatId, text: "Управление мероприятиями:", reply_markup: eventsMenu() });
          return new Response("OK");
        }
        if (text === "➕ Добавить программу") {
          await env.DB.prepare("UPDATE users SET state = 'add_prog_name' WHERE tg_id = ?").bind(userId).run();
          await callTelegram(token, "sendMessage", { chat_id: chatId, text: "Введите название программы:", reply_markup: cancelMenu() });
          return new Response("OK");
        }
        if (text === "➕ Добавить гостя") {
          await env.DB.prepare("UPDATE users SET state = 'add_guest_name' WHERE tg_id = ?").bind(userId).run();
          await callTelegram(token, "sendMessage", { chat_id: chatId, text: "Введите имя ребенка:", reply_markup: cancelMenu() });
          return new Response("OK");
        }
        if (text === "📋 Список гостей") {
          const events = await env.DB.prepare("SELECT e.*, p.name as prog_name FROM events e LEFT JOIN programs p ON e.program_id = p.id").all();
          if (events.results.length === 0) {
            await callTelegram(token, "sendMessage", { chat_id: chatId, text: "Гостей пока нет." });
          } else {
            const list = events.results.map(e => `👤 ${e.child_name} (${e.child_age} л.)\n📅 ${e.date} в ${e.time_start}\n🎭 ${e.prog_name || 'Без программы'}\n`).join("\n");
            await callTelegram(token, "sendMessage", { chat_id: chatId, text: `📋 Список гостей:\n\n${list}`, reply_markup: eventsMenu() });
          }
          return new Response("OK");
        }

        if (text === "📅 Распределение" && (user.roles.includes("Ивент") || user.roles.includes("Ст.Аниматор") || user.roles.includes("Ст.Официант") || user.roles.includes("Админ") || user.roles.includes("Управляющий"))) {
          const events = await env.DB.prepare("SELECT e.*, p.name as prog_name FROM events e LEFT JOIN programs p ON e.program_id = p.id").all();
          if (events.results.length === 0) {
            await callTelegram(token, "sendMessage", { chat_id: chatId, text: "Нет мероприятий." });
          } else {
            const kb = events.results.map(e => [{ text: `${e.child_name} | ${e.time_start}`, callback_data: `dist_ev_${e.id}` }]);
            await callTelegram(token, "sendMessage", { chat_id: chatId, text: "Выберите гостя для назначения:", reply_markup: { inline_keyboard: kb } });
          }
          return new Response("OK");
        }

        if (text === "🎭 Мои задачи") {
          const tasks = await env.DB.prepare(`
            SELECT e.*, p.name as prog_name 
            FROM assignments a JOIN events e ON a.event_id = e.id LEFT JOIN programs p ON e.program_id = p.id
            WHERE a.staff_id = ?
          `).bind(userId).all();
          if (tasks.results.length === 0) {
            await callTelegram(token, "sendMessage", { chat_id: chatId, text: "У вас нет задач.", reply_markup: mainMenu(user.roles) });
          } else {
            const list = tasks.results.map(t => `🕒 ${t.time_start} | ${t.prog_name}\n👶 ${t.child_name} (${t.child_age} л.)`).join("\n\n");
            await callTelegram(token, "sendMessage", { chat_id: chatId, text: `Ваши задачи:\n\n${list}`, reply_markup: mainMenu(user.roles) });
          }
          return new Response("OK");
        }

        if (text === "🗓 Моя занятость") {
          await env.DB.prepare("UPDATE users SET state = 'unavail_date' WHERE tg_id = ?").bind(userId).run();
          await callTelegram(token, "sendMessage", { chat_id: chatId, text: "Введите дату, когда вас не будет (ГГГГ-ММ-ДД):", reply_markup: cancelMenu() });
          return new Response("OK");
        }

        // --- СМЕНА (Мультироли) ---
        if (text === "⏱ Смена") {
          const openShift = await env.DB.prepare("SELECT * FROM shifts WHERE user_id = ? AND end_time IS NULL").bind(userId).first();
          if (openShift) {
            await callTelegram(token, "sendMessage", { chat_id: chatId, text: `Вы сейчас на смене как ${openShift.role}.` });
          } else {
            const rolesArr = user.roles.split(',');
            if (rolesArr.length === 1) {
              await env.DB.prepare("INSERT INTO shifts (user_id, role, start_time) VALUES (?, ?, ?)").bind(userId, rolesArr[0], new Date().toISOString()).run();
              await callTelegram(token, "sendMessage", { chat_id: chatId, text: `✅ Смена начата (${rolesArr[0]}).`, reply_markup: mainMenu(user.roles) });
            } else {
              const kb = rolesArr.map(r => [{ text: `Начать как ${r}`, callback_data: `startshift_${r}` }]);
              await callTelegram(token, "sendMessage", { chat_id: chatId, text: "Кем вы выходите сегодня?", reply_markup: { inline_keyboard: kb } });
            }
          }
          return new Response("OK");
        }

        if (text === "Закончить смену") { // Заглушка, если нажмут текстом
          await callTelegram(token, "sendMessage", { chat_id: chatId, text: "Нажмите /start чтобы обновить меню." });
        }

        if (text === "💵 Моя ЗП") {
          const shifts = await env.DB.prepare("SELECT * FROM shifts WHERE user_id = ? AND end_time IS NOT NULL").bind(userId).all();
          const rateRes = await env.DB.prepare("SELECT rate_per_hour FROM rates WHERE role = ?").bind(user.roles.split(',')[0]).first();
          if (!rateRes) {
             await callTelegram(token, "sendMessage", { chat_id: chatId, text: "Ставка не установлена." });
             return new Response("OK");
          }
          let totalHours = 0;
          shifts.results.forEach(s => totalHours += (new Date(s.end_time) - new Date(s.start_time)) / 3600000);
          const salary = Math.round(totalHours * rateRes.rate_per_hour);
          await callTelegram(token, "sendMessage", { chat_id: chatId, text: `💵 Вы отработали: ${totalHours.toFixed(1)} ч.\n💰 К выплате: ${salary} руб.`, reply_markup: mainMenu(user.roles) });
          return new Response("OK");
        }

        if (text === "💰 Зарплаты" && (user.roles.includes("Управляющий") || user.roles.includes("Админ"))) {
          await env.DB.prepare("UPDATE users SET state = 'set_rate_role' WHERE tg_id = ?").bind(userId).run();
          await callTelegram(token, "sendMessage", { chat_id: chatId, text: "Введите название роли (Аниматор, Официант...):", reply_markup: cancelMenu() });
          return new Response("OK");
        }

        await callTelegram(token, "sendMessage", { chat_id: chatId, text: "В разработке...", reply_markup: mainMenu(user.roles) });
      }

      // --- ОБРАБОТКА КНОПОК ---
      if (update.callback_query) {
        const cb = update.callback_query;
        const chatId = cb.message.chat.id;
        const data = cb.data;
        const userId = cb.from.id;

        // Назначение программы гостю
        if (data.startsWith("setprog_")) {
          const parts = data.split("_");
          await env.DB.prepare("UPDATE events SET program_id = ? WHERE id = ?").bind(parseInt(parts[2]), parseInt(parts[1])).run();
          await callTelegram(token, "editMessageText", { chat_id: chatId, message_id: cb.message.message_id, text: `✅ Программа назначена.` });
          await callTelegram(token, "sendMessage", { chat_id: chatId, text: "Гость добавлен!", reply_markup: eventsMenu() });
        }

        // Начало смены с выбором роли
        if (data.startsWith("startshift_")) {
          const role = data.split("_")[1];
          await env.DB.prepare("INSERT INTO shifts (user_id, role, start_time) VALUES (?, ?, ?)").bind(userId, role, new Date().toISOString()).run();
          const user = await env.DB.prepare("SELECT roles FROM users WHERE tg_id = ?").bind(userId).first();
          await callTelegram(token, "editMessageText", { chat_id: chatId, message_id: cb.message.message_id, text: `✅ Смена начата (${role}).` });
          await callTelegram(token, "sendMessage", { chat_id: chatId, text: `Хорошего дня!`, reply_markup: mainMenu(user.roles) });
        }

        // Распределение
        if (data.startsWith("dist_ev_")) {
          const eventId = parseInt(data.split("_")[2]);
          const ev = await env.DB.prepare("SELECT * FROM events WHERE id = ?").bind(eventId).first();
          await callTelegram(token, "sendMessage", { 
            chat_id: chatId, text: `Гость: ${ev.child_name}`, 
            reply_markup: { inline_keyboard: [
              [{ text: "Назначить Аниматора", callback_data: `dist_role_${eventId}_Аниматор` }],
              [{ text: "Назначить Официанта", callback_data: `dist_role_${eventId}_Официант` }]
            ]} 
          });
        }

        if (data.startsWith("dist_role_")) {
          const parts = data.split("_");
          const eventId = parseInt(parts[2]);
          const reqRole = parts[3];
          
          // Ищем всех, у кого в строке ролей есть эта роль
          const staff = await env.DB.prepare("SELECT * FROM users WHERE roles LIKE ?").bind(`%${reqRole}%`).all();
          
          if (staff.results.length === 0) {
            await callTelegram(token, "sendMessage", { chat_id: chatId, text: `Нет сотрудников с ролью ${reqRole}.` });
          } else {
            const kb = staff.results.map(u => [{ text: u.name, callback_data: `dist_set_${eventId}_${u.tg_id}_${reqRole}` }]);
            await callTelegram(token, "sendMessage", { chat_id: chatId, text: `Выберите ${reqRole}а:`, reply_markup: { inline_keyboard: kb } });
          }
        }

        if (data.startsWith("dist_set_")) {
          const parts = data.split("_");
          const eventId = parseInt(parts[2]);
          const staffId = parseInt(parts[3]);
          const role = parts[4];
          
          await env.DB.prepare("INSERT INTO assignments (event_id, staff_id, role) VALUES (?, ?, ?)").bind(eventId, staffId, role).run();
          
          const staffUser = await env.DB.prepare("SELECT name FROM users WHERE tg_id = ?").bind(staffId).first();
          await callTelegram(token, "editMessageText", { chat_id: chatId, message_id: cb.message.message_id, text: `✅ ${role} ${staffUser.name} назначен!` });
          await callTelegram(token, "sendMessage", { chat_id: staffId, text: `🔔 Новая задача в "🎭 Мои задачи".` });
        }

        // Подтверждение сотрудника (выдача ролей)
        if (data.startsWith("approve_")) {
          const targetId = parseInt(data.split("_")[1]);
          await callTelegram(token, "sendMessage", { chat_id: chatId, text: "Напишите роли для сотрудника через запятую (например: Аниматор,Официант):" });
          // Тут мы временно меняем состояние Управляющего, чтобы он ввел роли
          await env.DB.prepare("UPDATE users SET state = ? WHERE tg_id = ?").bind(`set_roles_${targetId}`, userId).run();
        }

        if (data.startsWith("setrole_")) {
          // Больше не используется, так как роли вводятся текстом
        }

        await callTelegram(token, "answerCallbackQuery", { callback_query_id: cb.id });
      }
      
      // Дополнительная обработка ввода ролей для сотрудника
      if (update.message && update.message.text && update.message.text.length > 0) {
         const userId = update.message.from.id;
         const user = await env.DB.prepare("SELECT * FROM users WHERE tg_id = ?").bind(userId).first();
         if (user && user.state && user.state.startsWith("set_roles_")) {
             const targetId = parseInt(user.state.split("_")[2]);
             const rolesText = update.message.text.trim();
             await env.DB.prepare("UPDATE users SET roles = ?, is_confirmed = 1, state = NULL WHERE tg_id = ?").bind(rolesText, targetId).run();
             await callTelegram(env.BOT_TOKEN, "sendMessage", { chat_id: userId, text: `✅ Сотрудник подтвержден с ролями: ${rolesText}`, reply_markup: mainMenu(user.roles) });
             await callTelegram(env.BOT_TOKEN, "sendMessage", { chat_id: targetId, text: `🎉 Ваша заявка одобрена! Ваши роли: ${rolesText}. Нажмите /start.` });
         }
      }

      return new Response("OK");
    } catch (err) {
      return new Response("Error: " + err.message, { status: 500 });
    }
  }
};
