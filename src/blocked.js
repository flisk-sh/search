// Sites that are kept out of all web results and out of our own index, because they mislead people, are spam or do not suit everybody
// (docs/adr/0008, "Risks", and docs/adr/0010). Our kept answers are filtered too, so a name works from the deploy on. A name here takes its
// subdomains with it. Somebody reports a page as an issue of this repository, and a pull request adds the name.
export const BLOCKED = [];

export const isBlocked = (address, list = BLOCKED) => { if (!URL.canParse(address)) return false; const { hostname } = new URL(address); return list.some((name) => hostname === name || hostname.endsWith(`.${name}`)); };
