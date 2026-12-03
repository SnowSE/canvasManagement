import { lazy, Suspense } from "react";
import "./MonacoEditor.css";

const loadEditor = () => import("./InnerMonacoEditorOther");
const InnerMonacoEditor = lazy(loadEditor);

/**
 * Loads the editor before anything needs it (its code and Monaco itself,
 * about 2 s the first time), so the first item clicked opens sooner.
 */
export const warmEditor = () => {
  void loadEditor();
  void import("@monaco-editor/react").then(({ loader }) => loader.init());
};

export const MonacoEditor: React.FC<{
  value: string;
  onChange: (value: string) => void;
  /** What to colour the text as; markdown unless given. */
  language?: string;
}> = ({ value, onChange, language }) => {
  return (
    <Suspense fallback={null}>
      <InnerMonacoEditor value={value} onChange={onChange} language={language} />
    </Suspense>
  );
};
