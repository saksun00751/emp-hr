import { startTransition, type FormEvent } from "react";

/**
 * React 19 resets an uncontrolled form after every `<form action>` finishes,
 * even when the server rejected it — so a "not enough stock" error would wipe
 * everything the admin typed. Dispatching the action manually from onSubmit
 * keeps the fields (and `useActionState`'s pending/error state still work).
 */
export function submitKeepingInput(action: (formData: FormData) => void) {
  return (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const formData = new FormData(event.currentTarget);
    startTransition(() => action(formData));
  };
}
