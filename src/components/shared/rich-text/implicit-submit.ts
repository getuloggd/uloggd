/**
 * Submits a form as Enter in one of its fields does (the browser's implicit
 * submission): through its default button, the first submit button the
 * form owns, so the submit event's `submitter` is that button and its
 * `name` and `value` reach `FormData` and a React action as a click would
 * send them. `form.requestSubmit()` alone names no submitter: a list's
 * description sent with Mod+Enter would have left out the "Criar como
 * rascunho" intent that Enter in the list's name sends.
 *
 * As Enter, nothing is submitted while that button is disabled (a save on
 * its way); a form with no submit button is submitted by itself. Disabled
 * is `:disabled`, not the `disabled` property: a button inside a
 * `<fieldset disabled>` keeps the property false, and `requestSubmit`
 * would still send through it.
 */
export function submitImplicitly(form: HTMLFormElement) {
  const button = Array.from(form.elements).find(isSubmitButton);
  if (!button) {
    form.requestSubmit();
    return;
  }
  if (button.matches(":disabled")) return;
  form.requestSubmit(button);
}

/**
 * A submit button. `form.elements` lists a form's controls in tree order,
 * those outside it named by their `form` attribute included. It leaves out
 * an image button (`input type="image"`), which the site has none of.
 */
function isSubmitButton(
  element: Element,
): element is HTMLButtonElement | HTMLInputElement {
  return (
    (element.tagName === "BUTTON" || element.tagName === "INPUT") &&
    (element as HTMLButtonElement | HTMLInputElement).type === "submit"
  );
}
