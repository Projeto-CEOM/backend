const express = require("express");
const cors = require("cors");
const routes = require("./routes/Index");

const app = express();

var corsOptions = {
  origin: "*",
  optionsSuccessStatus: 200,
};

app.use(cors(corsOptions));
app.use(express.json());
app.use("/api", routes);

module.exports = app;
