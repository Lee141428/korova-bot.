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
      [{ text: "🎭 Мероприятия" }, { text: "💰 Зарплаты" }],
      [{ text: "⚙️ Настройки" }]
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
    [{ text: "↩️ В меню" }]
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

        if (user.state) {
          if (user.state === "add_prog_name") {
            await env.DB.prepare("UPDATE users SET state = 'add_prog_dur' WHERE tg_id = ?").bind(userId).run();
            await env.DB.prepare("INSERT INTO programs (name) VALUES (?)").bind(text).run();
            await callTelegram(token, "sendMessage", { chat_id: chatId, text: "Введите длительность (в минутах):", reply_markup: cancelMenu() });
            return new Response("OK");
          }
          if (user.state === "add_prog_dur") {
            const prog = await env.DB.prepare("SELECT id FROM programs ORDER BY id DESC LIMIT 1").first();
            await env.DB.prepare("UPDATE programs SET duration = ? WHERE id = ?").bind(parseInt(text), prog.id).run();
            await env.DB.prepare("UPDATE users SET state = NULL WHERE tg_id = ?").bind(userId).run();
            await callTelegram(token, "sendMessage", { chat_id: chatId, text: "✅ Программа добавлена!", reply_markup: eventsMenu() });
            return new Response("OK");
          }
        }

        if (text === "↩️ В меню") {
          await callTelegram(token, "sendMessage", { chat_id: chatId, text: "Главное меню:", reply_markup: mainMenu(user.role) });
          return new Response("OK");
        }

        if (text === "🎭 Мероприятия" && (user.role === "Управляющий" || user.role === "Админ")) {
          await callTelegram(token, "sendMessage", { chat_id: chatId, text: "Управление мероприятиями:", reply_markup: eventsMenu() });
          return new Response("OK");
        }

        if (text === "➕ Добавить программу") {
          await env.DB.prepare("UPDATE users SET state = 'add_prog_name' WHERE tg_id = ?").bind(userId).run();
          await callTelegram(token, "sendMessage", { chat_id: chatId, text: "Введите название программы:", reply_markup: cancelMenu() });
          return new Response("OK");
        }

        if (text === "👥 Сотрудники" && (user.role === "Управляющий" || user.role === "Админ")) {
          const pending = await env.DB.prepare("SELECT * FROM users WHERE is_confirmed = 0").all();
          if (pending.results.length === 0) {
            await callTelegram(token, "sendMessage", { chat_id: chatId, text: "Нет заявок." });
          } else {
            const keyboard = pending.results.map(u => [{ text: u.name, callback_data: `approve_${u.tg_id}` }]);
            await callTelegram(token, "sendMessage", { chat_id: chatId, text: "Выберите сотрудника:", reply_markup: { inline_keyboard: keyboard } });
          }
          return new Response("OK");
        }

        await callTelegram(token, "sendMessage", { chat_id: chatId, text: "В разработке...", reply_markup: mainMenu(user.role) });
      }

      if (update.callback_query) {
        const cb = update.callback_query;
        const chatId = cb.message.chat.id;
        const data = cb.data;

        if (data.startsWith("approve_")) {
          const targetId = parseInt(data.split("_")[1]);
          const roles = ["Аниматор", "Официант", "Ст.Аниматор", "Ст.Официант", "Ивент", "Админ", "Управляющий"];
          const keyboard = roles.map(r => [{ text: r, callback_data: `setrole_${targetId}_${r}` }]);
          await callTelegram(token, "sendMessage", { chat_id: chatId, text: "Выберите роль:", reply_markup: { inline_keyboard: keyboard } });
        }

        if (data.startsWith("setrole_")) {
          const parts = data.split("_");
          const targetId = parseInt(parts[1]);
          const role = parts[2];
          await env.DB.prepare("UPDATE users SET role = ?, is_confirmed = 1 WHERE tg_id = ?").bind(role, targetId).run();
          await callTelegram(token, "editMessageText", { chat_id: chatId, message_id: cb.message.message_id, text: `✅ Роль: ${role}` });
          await callTelegram(token, "sendMessage", { chat_id: targetId, text: `🎉 Роль: ${role}`, reply_markup: mainMenu(role) });
        }
        await callTelegram(token, "answerCallbackQuery", { callback_query_id: cb.id });
      }
      return new Response("OK");
    } catch (err) {
      return new Response("Error", { status: 500 });
    }
  }
};
