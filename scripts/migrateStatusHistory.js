const sequelize = require("../config/database");
const FruitCategory = require("../models/FruitCategory");
const CategoryStatusHistory = require("../models/CategoryStatusHistory");
const Policy = require("../models/Policy");
const { Op } = require("sequelize");

async function createStatusHistoryTable() {
  console.log("正在创建品类状态历史表...");
  await sequelize.query(`
    CREATE TABLE IF NOT EXISTS category_status_histories (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      category_id INTEGER NOT NULL,
      status TEXT NOT NULL CHECK (status IN ('拟备案', '已准入', '暂停')),
      effective_date TEXT NOT NULL,
      end_date TEXT,
      reason TEXT,
      remarks TEXT,
      source_policy_id INTEGER,
      created_at TEXT DEFAULT CURRENT_TIMESTAMP,
      updated_at TEXT DEFAULT CURRENT_TIMESTAMP
    )
  `);

  await sequelize.query(`
    CREATE INDEX IF NOT EXISTS idx_category_status_histories_category_id_effective_date 
    ON category_status_histories (category_id, effective_date)
  `);

  await sequelize.query(`
    CREATE INDEX IF NOT EXISTS idx_category_status_histories_effective_date 
    ON category_status_histories (effective_date)
  `);
  console.log("品类状态历史表创建完成");
}

async function backfillStatusHistories() {
  console.log("正在为现有品类回填状态历史记录...");

  const categories = await FruitCategory.findAll();
  let createdCount = 0;

  for (const category of categories) {
    const histories = [];
    const catId = category.id;

    if (category.firstApprovalDate) {
      histories.push({
        categoryId: catId,
        status: "拟备案",
        effectiveDate: "2000-01-01",
        endDate: category.firstApprovalDate,
        reason: "准入评估阶段",
      });

      histories.push({
        categoryId: catId,
        status: "已准入",
        effectiveDate: category.firstApprovalDate,
        endDate: null,
        reason: "首次准入",
      });
    } else if (category.status === "拟备案") {
      histories.push({
        categoryId: catId,
        status: "拟备案",
        effectiveDate: "2000-01-01",
        endDate: null,
        reason: "准入评估中",
      });
    }

    if (category.status === "暂停" && category.suspensionDate) {
      const lastHistory = histories[histories.length - 1];
      if (lastHistory) {
        lastHistory.endDate = category.suspensionDate;
      }

      const relatedPolicy = await Policy.findOne({
        include: [
          {
            model: require("../models/FruitCategory"),
            as: "categories",
            where: { id: catId },
            attributes: [],
            through: { attributes: [] },
          },
        ],
        where: {
          type: "暂停进口",
          effectiveDate: { [Op.lte]: category.suspensionDate },
        },
        order: [["effectiveDate", "DESC"]],
      });

      histories.push({
        categoryId: catId,
        status: "暂停",
        effectiveDate: category.suspensionDate,
        endDate: null,
        reason: category.suspensionReason,
        sourcePolicyId: relatedPolicy?.id,
      });
    }

    for (const history of histories) {
      const existing = await CategoryStatusHistory.findOne({
        where: {
          categoryId: history.categoryId,
          status: history.status,
          effectiveDate: history.effectiveDate,
        },
      });

      if (!existing) {
        await CategoryStatusHistory.create(history);
        createdCount++;
      }
    }
  }

  console.log(`成功创建 ${createdCount} 条状态历史记录`);
}

async function migrate() {
  try {
    await createStatusHistoryTable();
    await backfillStatusHistories();
    console.log("\n状态历史数据迁移完成！");
  } catch (error) {
    console.error("迁移失败:", error);
    throw error;
  } finally {
    await sequelize.close();
  }
}

migrate();
