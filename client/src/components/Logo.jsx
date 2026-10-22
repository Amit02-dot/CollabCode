import { Link } from 'react-router-dom';

export default function Logo() {
  return (
    <Link to="/" className="flex items-center gap-2 font-semibold text-white">
      <span className="grid h-8 w-8 place-items-center rounded-lg bg-indigo-500 font-mono text-sm">{'</>'}</span>
      CollabCode
    </Link>
  );
}
