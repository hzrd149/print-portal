// applesauce-react's `use$`, under a name the React Compiler recognizes as a
// hook. The compiler only treats `use` + capital letter as hooks, so it puts a
// bare `use$(...)` call inside a memo block and skips it on later renders, which
// breaks the hook order. Always import this instead of calling `use$` directly.
export { use$ as useObservableValue } from 'applesauce-react/hooks';
