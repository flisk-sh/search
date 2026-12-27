// Sites that are kept out of our own index, because they mislead people or are spam (docs/adr/0008, "Risks"). A name here takes its
// subdomains with it. Somebody reports a page as an issue of this repository, and a pull request adds the name.
export const BLOCKED = [];

export const isBlocked = (address, list = BLOCKED) => { const { hostname } = new URL(address); return list.some((name) => hostname === name || hostname.endsWith(`.${name}`)); };
