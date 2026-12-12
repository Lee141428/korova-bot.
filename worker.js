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

export default {
  async fetch(request, env, ctx) {
    if (request.method === "POST") {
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
            if (!user) {
              // Проверяем, есть ли вообще кто-то в базе. Если нет - это первый вход.
              const countRes = await env.DB.prepare("SELECT COUNT(*) as count FROM users").first();
              
              if (countRes.count === 0) {
                // Первый пользователь становится Управляющим
                await env.DB.prepare("INSERT INTO users (tg_id, name, role, is_confirmed) VALUES (?, ?, ?, ?)")
                  .bind(userId, msg.from.first_name, 'Управляющий', 1).run();
                await callTelegram(token, "sendMessage", {
                  chat_id: chatId,
                  text: "👑 Вы первый пользователь! Вам автоматически выдана роль Управляющего.",
                  reply_markup: mainMenu('Управляющий')
                });
              } else {
                await callTelegram(token, "sendMessage", {
                  chat_id: chatId,
                  text: "Добро пожаловать в центр «Оранжевая корова»!\nВведите код регистрации для сотрудников:"
                });
              }
            } else if (user.is_confirmed === 0) {
              await callTelegram(token, "sendMessage", {
                chat_id: chatId,
                text: "Ваша заявка на рассмотрении у Управляющего. Ожидайте."
              });
            } else {
              await callTelegram(token, "sendMessage", {
                chat_id: chatId,
                text: `С возвращением, ${user.name}!\nВаша роль: ${user.role}`,
                reply_markup: mainMenu(user.role)
              });
            }
            return new Response("OK");
          }

          if (!user) {
            if (text === "KOROVA2024") {
              await env.DB.prepare("INSERT INTO users (tg_id, name, role, is_confirmed) VALUES (?, ?, ?, ?)")
                .bind(userId, msg.from.first_name, 'Ожидает', 0).run();
              
              await callTelegram(token, "sendMessage", {
                chat_id: chatId,
                text: "✅ Код принят! Заявка отправлена Управляющему. Ожидайте подтверждения."
              });
            } else {
              await callTelegram(token, "sendMessage", { chat_id: chatId, text: "❌ Неверный код. Попробуйте снова." });
            }
            return new Response("OK");
          }

          if (user.is_confirmed === 0) {
             await callTelegram(token, "sendMessage", { chat_id: chatId, text: "Ожидайте подтверждения от Управляющего." });
             return new Response("OK");
          }

          // Заглушка для остальных кнопок
          await callTelegram(token, "sendMessage", { 
            chat_id: chatId, 
            text: "Функция в разработке...", 
            reply_markup: mainMenu(user.role) 
          });
        }
        return new Response("OK");
      } catch (err) {
        return new Response("Error", { status: 500 });
      }
    }
    return new Response("Bot is running");
  }
};

