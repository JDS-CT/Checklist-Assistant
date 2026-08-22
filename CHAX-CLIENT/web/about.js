(function () {
  "use strict";

  const form = document.getElementById("customDeliveryForm");
  if (!form) return;

  const submitButton = document.getElementById("customDeliverySubmit");
  const status = document.getElementById("customDeliveryStatus");

  function showStatus(message, state) {
    status.textContent = message;
    status.dataset.state = state || "";
  }

  async function readJson(response) {
    const payload = await response.json().catch(function () { return {}; });
    if (!response.ok) {
      const detail = payload && payload.error && payload.error.message;
      throw new Error(detail || "The request could not be delivered. Please try again.");
    }
    return payload;
  }

  form.addEventListener("submit", async function (event) {
    event.preventDefault();
    if (!form.reportValidity()) return;

    submitButton.disabled = true;
    showStatus("Preparing secure delivery…", "");

    try {
      const challengeResponse = await fetch("/api/v1/contact/challenge", {
        method: "POST",
        headers: { "Accept": "application/json" }
      });
      const challenge = await readJson(challengeResponse);
      const waitMilliseconds = Math.max(0, (challenge.not_before * 1000) - Date.now() + 75);
      if (waitMilliseconds) {
        await new Promise(function (resolve) { window.setTimeout(resolve, waitMilliseconds); });
      }

      const fields = new FormData(form);
      const deliveryResponse = await fetch("/api/v1/contact", {
        method: "POST",
        headers: {
          "Accept": "application/json",
          "Content-Type": "application/json"
        },
        body: JSON.stringify({
          topic: "custom-delivery",
          name: fields.get("name"),
          reply_to: fields.get("reply_to"),
          organization: fields.get("organization"),
          delivery_interest: fields.get("delivery_interest"),
          message: fields.get("message"),
          website: fields.get("website"),
          challenge: challenge.challenge
        })
      });
      const result = await readJson(deliveryResponse);
      form.reset();
      showStatus("Request #" + result.request_id + " was delivered. CVMewt can reply to the address you provided.", "success");
    } catch (error) {
      showStatus(error instanceof Error ? error.message : "Delivery failed. Please try again.", "error");
    } finally {
      submitButton.disabled = false;
    }
  });
}());
