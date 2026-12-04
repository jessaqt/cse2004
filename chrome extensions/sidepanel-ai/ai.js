const textarea = document.querySelector("textarea")
const sendButton = document.querySelector(".send")
const endpoint = "https://cse2004.com/api/openai/responses"
const apiKey = "ppxzrueqtf2x"

const messages = [
  { role: "system", content: "You are a helpful assistant." },
  { role: "assistant", content: "Hi there! How can I help you today?" }
]

function typingEffect(message, element, speed = 10) {
  for (let index = 0; index < message.length; index++) {
    setTimeout(() => {
      element.innerHTML += message[index]
      scrollToBottom()
    }, speed * index)
  }
}

function scrollToBottom() {
  const main = document.querySelector("main")
  main.scrollTop = main.scrollHeight
}

let generatingBubble = null

function showGeneratingBubble() {
  generatingBubble = document.createElement("div")
  generatingBubble.classList.add("message", "assistant", "generating")
  generatingBubble.setAttribute("aria-label", "Assistant is typing")
  generatingBubble.innerHTML =
    '<span class="ellipsis" aria-hidden="true"><span>.</span><span>.</span><span>.</span></span>'
  document.querySelector("main").appendChild(generatingBubble)
  scrollToBottom()
}

function removeGeneratingBubble() {
  generatingBubble?.remove()
  generatingBubble = null
}

function appendMessage(role, content) {
  messages.push({ role: role, content: content })

  const message = document.createElement("div")
  message.classList.add("message", role)

  if (role === "assistant") {
    typingEffect(content, message)
  } else {
    message.textContent = content
    textarea.value = ""
  }

  document.querySelector("main").appendChild(message)

  scrollToBottom()
}

function updateSendButton() {
  sendButton.disabled = !textarea.value.trim() || sendButton.dataset.busy === "true"
}

function sendMessage() {
  const text = textarea.value.trim()
  if (!text || sendButton.dataset.busy === "true") return

  if (apiKey === "your-api-key-here") {
    alert("Please provide your class API key (from your profile page on cse2004.com).")
    return
  }

  sendButton.dataset.busy = "true"
  updateSendButton()

  appendMessage("user", text)
  showGeneratingBubble()

  const options = {
    method: "POST",
    headers: { "Content-Type": "application/json", "Authorization": `Bearer ${apiKey}` },
    body: JSON.stringify({ input: messages })
  }

  fetch(endpoint, options)
    .then(response => response.json())
    .then(data => {
      removeGeneratingBubble()
      appendMessage("assistant", data.text ?? "")
    })
    .catch(() => removeGeneratingBubble())
    .finally(() => {
      sendButton.dataset.busy = "false"
      updateSendButton()
    })
}

sendButton.addEventListener("click", sendMessage)

textarea.addEventListener("input", updateSendButton)

textarea.addEventListener("keydown", (event) => {
  if (event.key === "Enter" && !event.shiftKey) {
    event.preventDefault()
    sendMessage()
  }
})

updateSendButton()
