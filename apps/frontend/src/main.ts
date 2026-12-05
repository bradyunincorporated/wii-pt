import { mount } from "svelte";

// The participant's guided session is the app. The earlier dashboard stays available to the team at /?lab=1.
const lab = new URLSearchParams(window.location.search).get("lab") === "1";
const target = document.getElementById("app")!;

if (lab) {
  document.title = "Lab view · wiipt";
  void Promise.all([import("./app.css"), import("./Lab.svelte")]).then(([, view]) => mount(view.default, { target }));
} else {
  void Promise.all([import("./guided.css"), import("./App.svelte")]).then(([, view]) => mount(view.default, { target }));
}
