/** Справка и обратная связь нового вида: открыты ли и что в них набрано. */
import { useState } from "react";
import { useFeedbackForm } from "@/hooks/useFeedbackForm";

export function useStaffService() {
  const [helpOpen, setHelpOpen] = useState(false);
  const [helpTab, setHelpTab] = useState<"screen" | "all" | "news">("screen");
  const [helpSearch, setHelpSearch] = useState("");
  const [feedbackOpen, setFeedbackOpen] = useState(false);
  const feedback = useFeedbackForm(() => setFeedbackOpen(false));
  const closeFeedback = () => {
    setFeedbackOpen(false);
    feedback.resetState();
  };
  return { helpOpen, setHelpOpen, helpTab, setHelpTab, helpSearch, setHelpSearch, feedbackOpen, setFeedbackOpen, feedback, closeFeedback };
}

export type StaffService = ReturnType<typeof useStaffService>;
