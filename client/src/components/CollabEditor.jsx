import { useEffect, useRef } from 'react';
import * as monaco from 'monaco-editor';
import editorWorker from 'monaco-editor/esm/vs/editor/editor.worker?worker';
import tsWorker from 'monaco-editor/esm/vs/language/typescript/ts.worker?worker';
import { MonacoBinding } from 'y-monaco';

self.MonacoEnvironment = {
  getWorker(_id, label) {
    return label === 'typescript' || label === 'javascript' ? new tsWorker() : new editorWorker();
  },
};

export const LANGUAGES = {
  python: { label: 'Python', starter: 'def two_sum(nums, target):\n    seen = {}\n    for i, n in enumerate(nums):\n        if target - n in seen:\n            return [seen[target - n], i]\n        seen[n] = i\n\n\nprint(two_sum([2, 7, 11, 15], 9))\n' },
  javascript: { label: 'JavaScript', starter: 'function twoSum(nums, target) {\n  const seen = new Map();\n  for (let i = 0; i < nums.length; i++) {\n    if (seen.has(target - nums[i])) return [seen.get(target - nums[i]), i];\n    seen.set(nums[i], i);\n  }\n}\n\nconsole.log(twoSum([2, 7, 11, 15], 9));\n' },
  cpp: { label: 'C++', starter: '#include <iostream>\n#include <unordered_map>\n#include <vector>\nusing namespace std;\n\nvector<int> twoSum(const vector<int>& nums, int target) {\n    unordered_map<int, int> seen;\n    for (int i = 0; i < (int)nums.size(); i++) {\n        if (seen.count(target - nums[i])) return {seen[target - nums[i]], i};\n        seen[nums[i]] = i;\n    }\n    return {};\n}\n\nint main() {\n    auto r = twoSum({2, 7, 11, 15}, 9);\n    cout << r[0] << " " << r[1] << endl;\n}\n' },
};

// Monaco editor bound to the room's shared text. Remote cursors come from Yjs awareness.
export default function CollabEditor({ room, language, onReady }) {
  const containerRef = useRef(null);
  const editorRef = useRef(null);

  useEffect(() => {
    if (!room) return;
    const editor = monaco.editor.create(containerRef.current, {
      value: '',
      language,
      theme: 'vs-dark',
      automaticLayout: true,
      fontSize: 14,
      minimap: { enabled: false },
      scrollBeyondLastLine: false,
      padding: { top: 12 },
    });
    editorRef.current = editor;
    const binding = new MonacoBinding(room.doc.getText('code'), editor.getModel(), new Set([editor]), room.awareness);
    onReady?.(editor);
    return () => {
      binding.destroy();
      editor.dispose();
      editorRef.current = null;
    };
    // The editor is created once per room; language changes are handled below.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [room]);

  useEffect(() => {
    const model = editorRef.current?.getModel();
    if (model) monaco.editor.setModelLanguage(model, language);
  }, [language]);

  return <div ref={containerRef} className="h-full w-full" />;
}
