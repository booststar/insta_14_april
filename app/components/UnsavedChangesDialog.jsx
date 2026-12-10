import { Modal, Text } from "@shopify/polaris";

/**
 * The "you have unsaved changes" confirmation.
 *
 * Two places need this prompt and they are not the same event:
 *
 *   • leaving the page   — react-router's blocker is holding a navigation
 *   • closing the editor — the configurator panel is collapsing in place
 *
 * They were two copies of the same 30-line Polaris Modal, differing only in
 * their labels and which handlers they called. Copies drift: fix the wording
 * or the loading state in one and the other keeps the old behaviour. One
 * component with two call sites keeps the shape identical and leaves the
 * behaviour where it belongs — at the call site.
 *
 * Deliberately a Polaris Modal rather than a hand-rolled overlay: see the
 * boundary rule at the top of dashboardUI.jsx. Polaris traps focus and wires
 * Escape, which a destructive confirmation must not get wrong.
 *
 * @param {object}   props
 * @param {boolean}  props.open
 * @param {string}   props.title
 * @param {string}   props.body
 * @param {string}   props.saveLabel      primary, non-destructive action
 * @param {string}   props.discardLabel   destructive action
 * @param {string}   props.cancelLabel    the "never mind" action
 * @param {Function} props.onSave
 * @param {Function} props.onDiscard
 * @param {Function} props.onCancel       also used for onClose (Escape, backdrop)
 * @param {boolean}  [props.loading]      disables the escape hatches while saving
 */
export function UnsavedChangesDialog({
  open,
  title,
  body,
  saveLabel,
  discardLabel,
  cancelLabel,
  onSave,
  onDiscard,
  onCancel,
  loading = false,
}) {
  return (
    <Modal
      open={open}
      onClose={onCancel}
      title={title}
      primaryAction={{
        content: saveLabel,
        loading,
        onAction: onSave,
      }}
      secondaryActions={[
        {
          content: discardLabel,
          destructive: true,
          disabled: loading,
          onAction: onDiscard,
        },
        {
          content: cancelLabel,
          disabled: loading,
          onAction: onCancel,
        },
      ]}
    >
      <Modal.Section>
        <Text as="p">{body}</Text>
      </Modal.Section>
    </Modal>
  );
}
