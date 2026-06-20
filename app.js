const express = require("express");
const cors = require("cors");
const bodyParser = require("body-parser");
const fs = require("fs");
const path = require("path");

const sequelize = require("./config/database");

const portsRouter = require("./routes/ports");
const fruitCategoriesRouter = require("./routes/fruitCategories");
const importRecordsRouter = require("./routes/importRecords");
const statisticsRouter = require("./routes/statistics");
const { router: policiesRouter } = require("./routes/policies");

const app = express();
const PORT = process.env.PORT || 3000;

app.use(cors());
app.use(bodyParser.json({ limit: "10mb" }));
app.use(bodyParser.urlencoded({ extended: true }));

app.use((req, res, next) => {
  console.log(`[${new Date().toISOString()}] ${req.method} ${req.url}`);
  next();
});

app.get("/api/health", (req, res) => {
  res.json({
    code: 0,
    message: "OK",
    data: {
      service: "广西口岸东盟水果进口台账系统",
      version: "1.0.0",
      status: "running",
      timestamp: new Date().toISOString(),
    },
  });
});

app.use("/api/ports", portsRouter);
app.use("/api/categories", fruitCategoriesRouter);
app.use("/api/imports", importRecordsRouter);
app.use("/api/statistics", statisticsRouter);
app.use("/api/policies", policiesRouter);

app.get("/api", (req, res) => {
  const dbPath = path.join(__dirname, "database.sqlite");
  const dbExists = fs.existsSync(dbPath);
  const dbSize = dbExists ? fs.statSync(dbPath).size : 0;

  res.json({
    code: 0,
    message: "success",
    data: {
      name: "广西口岸东盟水果进口台账管理系统",
      description: "管理广西对外开放口岸与东盟进口水果品类的台账系统",
      database: {
        exists: dbExists,
        size: `${(dbSize / 1024 / 1024).toFixed(2)} MB`,
      },
      endpoints: {
        health: "GET /api/health",
        ports: {
          list: "GET /api/ports",
          detail: "GET /api/ports/:id",
          categories: "GET /api/ports/:id/categories",
          create: "POST /api/ports",
          update: "PUT /api/ports/:id",
          delete: "DELETE /api/ports/:id",
        },
        categories: {
          list: "GET /api/categories",
          countries: "GET /api/categories/countries",
          detail: "GET /api/categories/:id",
          ports: "GET /api/categories/:id/ports",
          create: "POST /api/categories",
          update: "PUT /api/categories/:id",
          updateStatus: "PATCH /api/categories/:id/status",
          delete: "DELETE /api/categories/:id",
        },
        imports: {
          list: "GET /api/imports",
          detail: "GET /api/imports/:id",
          create: "POST /api/imports",
          batch: "POST /api/imports/batch",
          update: "PUT /api/imports/:id",
          delete: "DELETE /api/imports/:id",
        },
        statistics: {
          overview: "GET /api/statistics/overview",
          byPort: "GET /api/statistics/by-port",
          byCategory: "GET /api/statistics/by-category",
          byCountry: "GET /api/statistics/by-country",
          portApprovedCategories:
            "GET /api/statistics/port/:id/approved-categories",
          portRanking: "GET /api/statistics/port/:id/ranking",
          categoryYoY: "GET /api/statistics/category/:id/yoy",
          timeSeries: "GET /api/statistics/time-series",
          policyOverview: "GET /api/statistics/policy-overview",
          policyImpact: "GET /api/statistics/policy-impact/:id",
          policyYoY: "GET /api/statistics/policy-yoy/:id",
        },
        policies: {
          list: "GET /api/policies",
          detail: "GET /api/policies/:id",
          create: "POST /api/policies",
          update: "PUT /api/policies/:id",
          updateStatus: "PATCH /api/policies/:id/status",
          delete: "DELETE /api/policies/:id",
          updatePorts: "POST /api/policies/:id/ports",
          updateCategories: "POST /api/policies/:id/categories",
          hitRecords: "GET /api/policies/:id/hit-records",
          matchRecord: "POST /api/policies/match-record",
          backfillMatching: "POST /api/policies/backfill-matching",
        },
      },
    },
  });
});

app.use((err, req, res, next) => {
  console.error("[ERROR]", err);
  res.status(500).json({
    code: 1,
    message: "服务器内部错误",
    error: process.env.NODE_ENV === "development" ? err.message : undefined,
  });
});

app.use((req, res) => {
  res.status(404).json({
    code: 1,
    message: "接口不存在",
    path: req.url,
  });
});

async function startServer() {
  try {
    await sequelize.authenticate();
    console.log("✓ 数据库连接成功");

    app.listen(PORT, () => {
      console.log("\n========================================");
      console.log("  广西口岸东盟水果进口台账管理系统");
      console.log("========================================");
      console.log(`\n  服务启动成功！`);
      console.log(`  本地访问: http://localhost:${PORT}`);
      console.log(`  API根路径: http://localhost:${PORT}/api`);
      console.log(`  健康检查: http://localhost:${PORT}/api/health`);
      console.log(`\n  管理脚本:`);
      console.log(`    初始化数据: npm run init-db`);
      console.log(`    重置数据:   npm run reset-db`);
      console.log("\n========================================\n");
    });
  } catch (error) {
    console.error("✗ 启动失败:", error);
    process.exit(1);
  }
}

if (require.main === module) {
  startServer();
}

module.exports = app;
