const TELEGRAM_API = "https://api.telegram.org/bot";

async function callTelegram(token, method, payload) {
  const res = await fetch(`${TELEGRAM_API}${token}/${method}`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload),
  });
  return res.json();
}

function mainMenu(role) {
  let rows = [];
  if (role === 'Управляющий' || role === 'Админ') {
    rows = [
  [{ text: "📅 Расписание" }, { text: "👥 Сотрудники" }],
  [{ text: "🎭 Мероприятия" }, { text: "📅 Распределение" }],
  [{ text: "💰 Зарплаты" }, { text: "⚙️ Настройки" }]
];
  } else if (role === 'Ивент' || role === 'Ст.Аниматор' || role === 'Ст.Официант') {
    rows = [
      [{ text: "📅 Распределение" }, { text: "🎭 Мои задачи" }],
      [{ text: "⏱ Смена" }, { text: "💵 Моя ЗП" }]
    ];
  } else {
    rows = [
      [{ text: "🎭 Мои задачи" }],
      [{ text: "⏱ Смена" }, { text: "💵 Моя ЗП" }]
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
              await env.DB.prepare("INSERT INTO users (tg_id, name, role, is_confirmed) VALUES (?, ?, ?, ?)")
                .bind(userId, msg.from.first_name, 'Управляющий', 1).run();
              await callTelegram(token, "sendMessage", { chat_id: chatId, text: "👑 Вы первый! Роль: Управляющий.", reply_markup: mainMenu('Управляющий') });
            } else {
              await callTelegram(token, "sendMessage", { chat_id: chatId, text: "Введите код регистрации:" });
            }
          } else if (user.is_confirmed === 0) {
            await callTelegram(token, "sendMessage", { chat_id: chatId, text: "Ожидайте подтверждения." });
          } else {
            await callTelegram(token, "sendMessage", { chat_id: chatId, text: `С возвращением, ${user.name}!`, reply_markup: mainMenu(user.role) });
          }
          return new Response("OK");
        }

        if (!user && text === "KOROVA2024") {
          await env.DB.prepare("INSERT INTO users (tg_id, name, role, is_confirmed) VALUES (?, ?, ?, ?)")
            .bind(userId, msg.from.first_name, 'Ожидает', 0).run();
          await callTelegram(token, "sendMessage", { chat_id: chatId, text: "✅ Код принят! Ждите." });
          return new Response("OK");
        }

        if (!user || user.is_confirmed === 0) return new Response("OK");

        if (text === "❌ Отмена") {
          await env.DB.prepare("UPDATE users SET state = NULL WHERE tg_id = ?").bind(userId).run();
          await callTelegram(token, "sendMessage", { chat_id: chatId, text: "Отменено.", reply_markup: mainMenu(user.role) });
          return new Response("OK");
        }

        // --- СОСТОЯНИЯ ВВОДА ---
        if (user.state) {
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
              await callTelegram(token, "sendMessage", { chat_id: chatId, text: "Нет программ. Сначала добавьте.", reply_markup: eventsMenu() });
            } else {
              const kb = progs.results.map(p => [{ text: p.name, callback_data: `setprog_${ev.id}_${p.id}` }]);
              await callTelegram(token, "sendMessage", { chat_id: chatId, text: "Выберите программу:", reply_markup: { inline_keyboard: kb } });
            }
            return new Response("OK");
          }
        }

        // --- МЕНЮ ---
        if (text === "↩️ В меню") {
          await callTelegram(token, "sendMessage", { chat_id: chatId, text: "Главное меню:", reply_markup: mainMenu(user.role) });
          return new Response("OK");
        }

        // --- УПРАВЛЯЮЩИЙ / АДМИН ---
        if (text === "🎭 Мероприятия" && (user.role === "Управляющий" || user.role === "Админ")) {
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

        // --- РАСПРЕДЕЛЕНИЕ (Ивент / Ст.) ---
        if (text === "📅 Распределение" && (user.role === "Ивент" || user.role === "Ст.Аниматор" || user.role === "Ст.Официант" || user.role === "Админ" || user.role === "Управляющий")) {
          const events = await env.DB.prepare("SELECT e.*, p.name as prog_name FROM events e LEFT JOIN programs p ON e.program_id = p.id").all();
          if (events.results.length === 0) {
            await callTelegram(token, "sendMessage", { chat_id: chatId, text: "Нет мероприятий для распределения." });
          } else {
            const kb = events.results.map(e => [{ text: `${e.child_name} | ${e.time_start}`, callback_data: `dist_ev_${e.id}` }]);
            await callTelegram(token, "sendMessage", { chat_id: chatId, text: "Выберите гостя для назначения персонала:", reply_markup: { inline_keyboard: kb } });
          }
          return new Response("OK");
        }

        // --- МОИ ЗАДАЧИ (Сотрудники) ---
        if (text === "🎭 Мои задачи") {
          const tasks = await env.DB.prepare(`
            SELECT e.*, p.name as prog_name 
            FROM assignments a 
            JOIN events e ON a.event_id = e.id 
            LEFT JOIN programs p ON e.program_id = p.id
            WHERE a.staff_id = ?
          `).bind(userId).all();

          if (tasks.results.length === 0) {
            await callTelegram(token, "sendMessage", { chat_id: chatId, text: "У вас нет назначенных задач.", reply_markup: mainMenu(user.role) });
          } else {
            const list = tasks.results.map(t => `🕒 ${t.time_start} | ${t.prog_name}\n👶 Ребенок: ${t.child_name} (${t.child_age} л.)`).join("\n\n");
            await callTelegram(token, "sendMessage", { chat_id: chatId, text: `Ваши задачи:\n\n${list}`, reply_markup: mainMenu(user.role) });
          }
          return new Response("OK");
        }

        // Заглушки
        await callTelegram(token, "sendMessage", { chat_id: chatId, text: "В разработке...", reply_markup: mainMenu(user.role) });
      }

      // --- ОБРАБОТКА КНОПОК ---
      if (update.callback_query) {
        const cb = update.callback_query;
        const chatId = cb.message.chat.id;
        const data = cb.data;

        if (data.startsWith("setprog_")) {
          const parts = data.split("_");
          const eventId = parseInt(parts[1]);
          const progId = parseInt(parts[2]);
          await env.DB.prepare("UPDATE events SET program_id = ? WHERE id = ?").bind(progId, eventId).run();
          const prog = await env.DB.prepare("SELECT name FROM programs WHERE id = ?").bind(progId).first();
          await callTelegram(token, "editMessageText", { chat_id: chatId, message_id: cb.message.message_id, text: `✅ Назначена программа: ${prog.name}` });
          await callTelegram(token, "sendMessage", { chat_id: chatId, text: "Гость добавлен!", reply_markup: eventsMenu() });
        }

        if (data.startsWith("dist_ev_")) {
          const eventId = parseInt(data.split("_")[2]);
          const ev = await env.DB.prepare("SELECT * FROM events WHERE id = ?").bind(eventId).first();
          await callTelegram(token, "sendMessage", { 
            chat_id: chatId, 
            text: `Управление гостем: ${ev.child_name}`, 
            reply_markup: { inline_keyboard: [
              [{ text: "Назначить Аниматора", callback_data: `dist_role_${eventId}_Аниматор` }],
              [{ text: "Назначить Официанта", callback_data: `dist_role_${eventId}_Официант` }]
            ]} 
          });
        }

        if (data.startsWith("dist_role_")) {
          const parts = data.split("_");
          const eventId = parseInt(parts[2]);
          const role = parts[3]; // Аниматор или Официант
          
          const staff = await env.DB.prepare("SELECT * FROM users WHERE role = ?").bind(role).all();
          if (staff.results.length === 0) {
            await callTelegram(token, "sendMessage", { chat_id: chatId, text: `Нет сотрудников с ролью ${role}.` });
          } else {
            const kb = staff.results.map(u => [{ text: u.name, callback_data: `dist_set_${eventId}_${u.tg_id}_${role}` }]);
            await callTelegram(token, "sendMessage", { chat_id: chatId, text: `Выберите ${role}а:`, reply_markup: { inline_keyboard: kb } });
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
          
          await callTelegram(token, "sendMessage", { 
            chat_id: staffId, 
            text: `🔔 У вас новая задача! Зайдите в "🎭 Мои задачи" для просмотра.` 
          });
        }

        await callTelegram(token, "answerCallbackQuery", { callback_query_id: cb.id });
      }
      return new Response("OK");
    } catch (err) {
      return new Response("Error", { status: 500 });
    }
  }
};
