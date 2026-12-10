const response = await fetch(new URL("./data/trail.json", import.meta.url));
if (!response.ok) throw new Error("Trail data is unavailable");
const trail = await response.json();
document.querySelector("[data-length]").textContent = trail.lengthKm + " km";
