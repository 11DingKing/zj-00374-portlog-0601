const sequelize = require("../config/database");
const Port = require("../models/Port");
const FruitCategory = require("../models/FruitCategory");
const ImportRecord = require("../models/ImportRecord");
const Policy = require("../models/Policy");
const PolicyPort = require("../models/PolicyPort");
const PolicyCategory = require("../models/PolicyCategory");
const ImportRecordPolicy = require("../models/ImportRecordPolicy");
const { ports, fruitCategories, policies } = require("../data/seedData");
const { Op } = require("sequelize");

function generateImportRecords() {
  const records = [];
  const months = [
    "2024-01",
    "2024-02",
    "2024-03",
    "2024-04",
    "2024-05",
    "2024-06",
    "2025-01",
    "2025-02",
    "2025-03",
    "2025-04",
    "2025-05",
    "2025-06",
  ];
  const rng = () => Math.random();

  for (let catIdx = 0; catIdx < fruitCategories.length; catIdx++) {
    const category = fruitCategories[catIdx];
    const categoryId = catIdx + 1;

    if (category.status === "拟备案") continue;

    const applicablePortIds = category.applicablePortIds;

    for (const portId of applicablePortIds) {
      for (const ym of months) {
        const year = parseInt(ym.substring(0, 4));
        const month = parseInt(ym.substring(5, 7));

        if (category.status === "暂停" && category.suspensionDate) {
          const suspendYear = parseInt(category.suspensionDate.substring(0, 4));
          const suspendMonth = parseInt(
            category.suspensionDate.substring(5, 7),
          );
          if (
            year > suspendYear ||
            (year === suspendYear && month >= suspendMonth)
          ) {
            continue;
          }
        }

        if (category.firstApprovalDate) {
          const approvalYear = parseInt(
            category.firstApprovalDate.substring(0, 4),
          );
          const approvalMonth = parseInt(
            category.firstApprovalDate.substring(5, 7),
          );
          if (
            year < approvalYear ||
            (year === approvalYear && month < approvalMonth)
          ) {
            continue;
          }
        }

        let baseQty = 10 + rng() * 490;
        const growthFactor = year === 2025 ? 1.1 + rng() * 0.5 : 1.0;
        const seasonFactor = month >= 4 && month <= 9 ? 1.3 : 0.8;
        baseQty = baseQty * growthFactor * seasonFactor;

        const quantity = parseFloat(baseQty.toFixed(2));
        const value = parseFloat((quantity * (2 + rng() * 8)).toFixed(2));
        const batchCount = Math.floor(5 + rng() * 95);

        records.push({
          portId,
          categoryId,
          yearMonth: ym,
          quantity,
          value,
          batchCount,
        });
      }
    }
  }

  return records;
}

async function seedPolicies() {
  console.log("正在导入专项政策数据...");
  for (const policyData of policies) {
    const { portIds, categoryIds, ...policyFields } = policyData;
    const policy = await Policy.create(policyFields);
    if (Array.isArray(portIds) && portIds.length > 0) {
      await policy.setPorts(portIds);
    }
    if (Array.isArray(categoryIds) && categoryIds.length > 0) {
      await policy.setCategories(categoryIds);
    }
  }
  console.log(`成功导入 ${policies.length} 条专项政策`);
}

async function autoTagExistingRecords() {
  console.log("正在自动标记进口记录的政策命中...");
  const records = await ImportRecord.findAll();
  const allPolicies = await Policy.findAll({
    where: { status: "生效中" },
    include: [
      {
        model: Port,
        as: "ports",
        attributes: ["id"],
        through: { attributes: [] },
      },
      {
        model: FruitCategory,
        as: "categories",
        attributes: ["id"],
        through: { attributes: [] },
      },
    ],
  });

  let taggedCount = 0;
  const bulkData = [];

  for (const record of records) {
    const yearMonthDate = `${record.yearMonth}-01`;
    for (const policy of allPolicies) {
      const pPortIds = policy.ports.map((p) => p.id);
      const pCatIds = policy.categories.map((c) => c.id);
      const effectiveOk =
        new Date(policy.effectiveDate) <= new Date(yearMonthDate);
      const expiryOk =
        !policy.expiryDate ||
        new Date(policy.expiryDate) >= new Date(yearMonthDate);
      if (
        effectiveOk &&
        expiryOk &&
        pPortIds.includes(record.portId) &&
        pCatIds.includes(record.categoryId)
      ) {
        bulkData.push({
          importRecordId: record.id,
          policyId: policy.id,
        });
        taggedCount++;
      }
    }
  }

  if (bulkData.length > 0) {
    await ImportRecordPolicy.bulkCreate(bulkData, { ignoreDuplicates: true });
  }
  console.log(`成功标记 ${taggedCount} 条记录的政策命中关系`);
}

async function initializeDatabase() {
  try {
    console.log("正在同步数据库结构...");
    await sequelize.sync({ force: true });
    console.log("数据库结构同步完成");

    console.log("正在导入口岸数据...");
    const createdPorts = await Port.bulkCreate(ports);
    console.log(`成功导入 ${createdPorts.length} 个口岸`);

    console.log("正在导入水果品类数据...");
    const categoryData = fruitCategories.map((cat) => ({
      ...cat,
      applicablePortIds: JSON.stringify(cat.applicablePortIds),
    }));
    const createdCategories = await FruitCategory.bulkCreate(categoryData);
    console.log(`成功导入 ${createdCategories.length} 个水果品类`);

    console.log("正在生成进口记录示例数据...");
    const importRecords = generateImportRecords();
    const createdRecords = await ImportRecord.bulkCreate(importRecords, {
      validate: true,
      ignoreDuplicates: true,
    });
    console.log(`成功生成 ${createdRecords.length} 条进口记录`);

    await seedPolicies();
    await autoTagExistingRecords();

    console.log("\n数据库初始化完成！");
    console.log("\n数据统计：");
    console.log(`  - 口岸总数: ${createdPorts.length}`);
    const stats = await FruitCategory.findAll({
      attributes: [
        "status",
        [sequelize.fn("COUNT", sequelize.col("id")), "count"],
      ],
      group: ["status"],
    });
    for (const s of stats) {
      console.log(`  - ${s.status}品类: ${s.dataValues.count}`);
    }
    console.log(`  - 进口记录总数: ${createdRecords.length}`);
    const policyCount = await Policy.count();
    const hitCount = await ImportRecordPolicy.count();
    console.log(`  - 专项政策总数: ${policyCount}`);
    console.log(`  - 政策命中记录数: ${hitCount}`);
  } catch (error) {
    console.error("数据库初始化失败:", error);
    throw error;
  } finally {
    await sequelize.close();
  }
}

initializeDatabase();
