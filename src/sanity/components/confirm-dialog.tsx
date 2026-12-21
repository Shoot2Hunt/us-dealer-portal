"use client";

import { useId } from "react";
import { Box, Button, Dialog, Flex, Stack, Text } from "@sanity/ui";

/**
 * "Are you sure?" as a Studio dialog, instead of the browser's own confirm box. Escape,
 * clicking outside and Cancel all close it, except while the action is running.
 */
export function ConfirmDialog(props: {
  title: string;
  children: React.ReactNode;
  confirmText: string;
  tone?: "critical" | "primary" | "caution";
  icon?: React.ComponentType;
  busy?: boolean;
  onConfirm: () => void;
  onCancel: () => void;
}) {
  const id = useId();
  const cancel = () => {
    if (!props.busy) props.onCancel();
  };
  return (
    <Dialog
      id={`confirm-${id}`}
      header={props.title}
      width={1}
      animate
      onClose={cancel}
      onClickOutside={cancel}
      footer={
        <Box padding={3}>
          <Flex gap={2} justify="flex-end">
            <Button mode="ghost" text="Cancel" onClick={cancel} disabled={props.busy} />
            <Button
              tone={props.tone ?? "critical"}
              icon={props.icon}
              text={props.confirmText}
              onClick={props.onConfirm}
              loading={props.busy}
              disabled={props.busy}
            />
          </Flex>
        </Box>
      }
    >
      <Box padding={4}>
        <Stack gap={3}>{typeof props.children === "string" ? <Text size={1}>{props.children}</Text> : props.children}</Stack>
      </Box>
    </Dialog>
  );
}
