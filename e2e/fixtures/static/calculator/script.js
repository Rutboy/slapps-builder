const form = document.querySelector("form");
const quantity = document.querySelector("#quantity");
const price = document.querySelector("#price");
const result = document.querySelector("#result");

function calculate() {
  result.value = form.checkValidity()
    ? (quantity.valueAsNumber * price.valueAsNumber).toFixed(2)
    : "";
}

form.addEventListener("input", calculate);
form.addEventListener("submit", (event) => event.preventDefault());
calculate();
