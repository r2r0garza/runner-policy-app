const localTime = new Intl.DateTimeFormat("en-US", { dateStyle: "medium", timeStyle: "short" });
const time = (iso) => `<time datetime="${iso}">${localTime.format(new Date(iso))}</time>`;

export function openNotes(button, submission, user, api, esc) {
  const path = `/api/submissions/${submission.id}/notes`;
  const isUnderwriter = user.role === "underwriter";
  const dialog = document.createElement("dialog");
  dialog.id = "submission-notes";
  dialog.className = "notes-dialog";
  dialog.setAttribute("aria-labelledby", "notes-title");
  dialog.innerHTML = `
    <header class="notes-heading"><h2 id="notes-title">Notes</h2><button type="button" class="secondary" data-close autofocus>Close</button></header>
    <p class="help">${esc(submission.number)}</p>
    <form class="notes-form" novalidate>
      <div class="field"><label for="note-text">Note</label>
      <textarea id="note-text" rows="4" required aria-describedby="note-counter"></textarea>
      <p class="help" id="note-counter">0 of 1,000 characters</p></div>
      ${isUnderwriter ? `<fieldset class="field"><legend>Visibility</legend><div class="choices">
        <label><input type="radio" name="visibility" value="shared" checked> Shared with producer</label>
        <label><input type="radio" name="visibility" value="internal"> Internal</label>
      </div></fieldset>` : ""}
      <button type="submit">Add note</button> <button type="button" class="secondary" data-cancel hidden>Cancel edit</button>
      <p role="alert" class="error" id="note-error"></p>
    </form>
    <p role="status" class="notes-message"></p>
    <p role="alert" class="error" data-list-error></p>
    <ol class="notes-list" role="list" aria-label="Submission notes"></ol>
    <button type="button" class="secondary" data-more hidden>Load older notes</button>`;
  button.closest("main").append(dialog);
  const form = dialog.querySelector("form");
  const field = form.querySelector("textarea");
  const submit = form.querySelector('[type="submit"]');
  const cancelEdit = form.querySelector("[data-cancel]");
  const visibility = form.querySelector("fieldset");
  const error = form.querySelector("[role=alert]");
  const status = dialog.querySelector("[role=status]");
  const listError = dialog.querySelector("[data-list-error]");
  const list = dialog.querySelector("ol");
  const more = dialog.querySelector("[data-more]");
  let editing = null;
  let draft;
  let cursor = null;
  let expiry;
  const count = (n) => { submission.noteCount = n; button.textContent = `Notes (${n})`; };
  const refreshCounter = () => { dialog.querySelector("#note-counter").textContent = `${field.value.trim().length} of 1,000 characters`; };
  function showFormError(message, invalid = true) {
    error.textContent = message;
    if (invalid) {
      field.setAttribute("aria-invalid", "true");
      field.setAttribute("aria-describedby", "note-counter note-error");
    }
    field.focus();
  }
  function clearFormError() {
    error.textContent = "";
    field.removeAttribute("aria-invalid");
    field.setAttribute("aria-describedby", "note-counter");
  }
  function finishEditing() {
    editing = null;
    field.value = draft ?? "";
    draft = undefined;
    if (visibility) visibility.hidden = false;
    submit.textContent = "Add note";
    cancelEdit.hidden = true;
    clearFormError();
    refreshCounter();
  }
  function expireActions() {
    clearTimeout(expiry);
    let next = Infinity;
    for (const action of list.querySelectorAll("[data-until]")) {
      const until = Number(action.dataset.until);
      if (until <= Date.now()) {
        if (action === document.activeElement) field.focus();
        action.remove();
      } else next = Math.min(next, until);
    }
    if (next < Infinity) expiry = setTimeout(expireActions, Math.max(1, next - Date.now()));
  }
  function noteItem(note) {
    const item = document.createElement("li");
    item.tabIndex = -1;
    const until = note.editableUntil ? ` data-until="${Date.parse(note.editableUntil)}"` : "";
    item.innerHTML = `<div class="notes-meta"><strong>${esc(note.author)}</strong>
      <span>${note.role === "underwriter" ? "Underwriter" : "Producer"}</span>${time(note.createdAt)}
      ${note.visibility === "internal" ? '<span class="notes-internal">Internal</span>' : ""}</div>`;
    if (note.deleted) {
      item.insertAdjacentHTML("beforeend", `<p class="notes-deleted">Note deleted by ${esc(note.deleted.by)} on ${time(note.deleted.at)}</p>`);
      return item;
    }
    item.insertAdjacentHTML("beforeend", `
      <p class="note-text">${esc(note.text)}</p>${note.editedAt ? '<span class="help">(edited)</span>' : ""}
      <div class="notes-actions">
        ${note.canEdit ? `<button type="button" class="link" data-edit${until}>Edit</button>` : ""}
        ${note.canDelete ? `<button type="button" class="link" data-delete${isUnderwriter ? "" : until}>Delete</button>` : ""}
      </div>
      ${note.hasHistory ? `<details><summary>Show history</summary><div></div></details>` : ""}`);
    item.querySelector("[data-edit]")?.addEventListener("click", (e) => {
      if (field.readOnly) return;
      if (!editing) draft = field.value;
      editing = { note, item, trigger: e.currentTarget };
      field.value = note.text;
      if (visibility) visibility.hidden = true;
      submit.textContent = "Save note";
      cancelEdit.hidden = false;
      clearFormError();
      refreshCounter();
      field.focus();
    });
    item.querySelector("[data-delete]")?.addEventListener("click", (e) => confirmDelete(note, item, e.currentTarget));
    const details = item.querySelector("details");
    details?.addEventListener("toggle", async () => {
      if (!details.open || details.dataset.loaded) return;
      const content = details.querySelector("div");
      details.dataset.loaded = "true";
      content.textContent = "Loading history…";
      try {
        const versions = await api("GET", `${path}/${note.id}/history`);
        content.innerHTML = `<ul>${versions.map((v) => `<li>${time(v.at)}<p class="note-text">${esc(v.text)}</p></li>`).join("")}</ul>`;
      } catch (err) {
        delete details.dataset.loaded;
        content.textContent = err.message;
      }
    });
    return item;
  }

  function confirmDelete(note, item, trigger) {
    if (field.readOnly) return;
    const confirm = document.createElement("dialog");
    confirm.className = "notes-confirm";
    confirm.setAttribute("aria-labelledby", "delete-note-title");
    confirm.innerHTML = `<h2 id="delete-note-title">Delete note?</h2><p>The note will be replaced by a deletion record.</p>
      <button type="button" class="secondary" autofocus>Cancel</button> <button type="button" data-confirm>Delete note</button>
      <p class="error" role="alert"></p>`;
    dialog.append(confirm);
    confirm.addEventListener("close", () => {
      confirm.remove();
      (trigger.isConnected ? trigger : field).focus();
    });
    confirm.querySelector("[autofocus]").addEventListener("click", () => confirm.close());
    const action = confirm.querySelector("[data-confirm]");
    const cancel = confirm.querySelector("[autofocus]");
    confirm.addEventListener("cancel", (e) => { if (action.disabled) e.preventDefault(); });
    action.addEventListener("click", async () => {
      action.disabled = cancel.disabled = true;
      try {
        const result = await api("DELETE", `${path}/${note.id}`);
        count(result.noteCount);
        if (editing?.note.id === note.id) finishEditing();
        item.replaceWith(noteItem(result.note));
        status.textContent = "Note deleted";
        confirm.close();
        expireActions();
      } catch (err) {
        confirm.querySelector("[role=alert]").textContent = err.message;
        action.disabled = cancel.disabled = false;
        action.focus();
      }
    });
    confirm.showModal();
  }

  async function loadNotes() {
    more.disabled = true;
    listError.textContent = "";
    const first = !cursor;
    if (first) status.textContent = "Loading notes…";
    try {
      const result = await api("GET", path + (cursor ? `?before=${encodeURIComponent(cursor)}` : ""));
      count(result.noteCount);
      list.append(...result.notes.map(noteItem));
      cursor = result.next;
      more.hidden = !cursor;
      more.textContent = "Load older notes";
      if (first) status.textContent = list.children.length ? "" : "No notes yet.";
      if (more.hidden && document.activeElement === more) (list.lastElementChild ?? field).focus();
      expireActions();
    } catch (err) {
      if (first) status.textContent = "";
      listError.textContent = err.message;
      more.hidden = false;
      if (first) more.textContent = "Retry loading notes";
    } finally {
      more.disabled = false;
      if (first) submit.disabled = false;
    }
  }

  field.addEventListener("input", () => { refreshCounter(); clearFormError(); });
  cancelEdit.addEventListener("click", () => {
    const trigger = editing.trigger;
    finishEditing();
    (trigger.isConnected ? trigger : field).focus();
  });
  form.addEventListener("submit", async (e) => {
    e.preventDefault();
    if (submit.disabled) return;
    clearFormError();
    const text = field.value.trim();
    if (!text) return showFormError("Enter a note");
    if (text.length > 1000) return showFormError("Notes can be at most 1,000 characters");
    const current = editing;
    submit.disabled = cancelEdit.disabled = field.readOnly = true;
    status.textContent = "";
    try {
      const result = current
        ? await api("PUT", `${path}/${current.note.id}`, { text })
        : await api("POST", path, { text, visibility: form.elements.visibility?.value ?? "shared" });
      count(result.noteCount);
      const item = noteItem(result.note);
      if (current) {
        current.item.replaceWith(item);
        finishEditing();
      } else {
        list.prepend(item);
        form.reset();
        refreshCounter();
      }
      status.textContent = current ? "Note saved" : "Note added";
      field.focus();
      expireActions();
    } catch (err) {
      showFormError(err.message, err.status === 400);
    } finally {
      submit.disabled = cancelEdit.disabled = field.readOnly = false;
    }
  });
  dialog.querySelector("[data-close]").addEventListener("click", () => { if (!field.readOnly) dialog.close(); });
  more.addEventListener("click", loadNotes);
  dialog.addEventListener("close", () => { clearTimeout(expiry); dialog.remove(); button.focus(); });
  dialog.addEventListener("cancel", (e) => { if (field.readOnly) e.preventDefault(); });
  dialog.showModal();
  submit.disabled = true;
  loadNotes();
}
