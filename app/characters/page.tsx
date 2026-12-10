import Link from "next/link";
import { characters } from "../../lib/manuscript";

export default function CharactersPage() {
  return (
    <>
      <header className="page-heading"><h1>Characters</h1></header>
      <ul className="character-grid">
        {characters.map((character) => (
          <li className="panel" key={character.id}>
            <p className="eyebrow">{character.role}</p>
            <h2><Link href={`/characters/${character.id}`}>{character.name}</Link></h2>
            <p>{character.startingSituation}</p>
          </li>
        ))}
      </ul>
    </>
  );
}
