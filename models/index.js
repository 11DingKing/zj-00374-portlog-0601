const sequelize = require("../config/database");
const { DataTypes } = require("sequelize");

const Port = sequelize.define(
  "Port",
  {
    id: { type: DataTypes.INTEGER, primaryKey: true, autoIncrement: true },
    name: { type: DataTypes.STRING(100), allowNull: false, unique: true },
    type: {
      type: DataTypes.ENUM(
        "公路",
        "铁路",
        "水运",
        "航空",
        "铁路公路联运",
        "水铁联运",
      ),
      allowNull: false,
    },
    transportModes: {
      type: DataTypes.JSON,
      allowNull: false,
      get() {
        const v = this.getDataValue("transportModes");
        if (typeof v === "string") {
          try {
            return JSON.parse(v);
          } catch (e) {
            return v;
          }
        }
        return v;
      },
      set(value) {
        if (Array.isArray(value)) {
          this.setDataValue("transportModes", JSON.stringify(value));
        } else {
          this.setDataValue("transportModes", value);
        }
      },
    },
    location: { type: DataTypes.STRING(200) },
    description: { type: DataTypes.TEXT },
  },
  { tableName: "ports", comment: "对外开放口岸表" },
);

const FruitCategory = sequelize.define(
  "FruitCategory",
  {
    id: { type: DataTypes.INTEGER, primaryKey: true, autoIncrement: true },
    name: { type: DataTypes.STRING(100), allowNull: false },
    scientificName: { type: DataTypes.STRING(200) },
    sourceCountry: { type: DataTypes.STRING(100), allowNull: false },
    customsPolicy: { type: DataTypes.TEXT },
    firstApprovalDate: { type: DataTypes.DATEONLY },
    applicablePortIds: {
      type: DataTypes.TEXT,
      allowNull: false,
      get() {
        const v = this.getDataValue("applicablePortIds");
        if (typeof v === "string") {
          try {
            return JSON.parse(v);
          } catch (e) {
            return [];
          }
        }
        return v || [];
      },
      set(value) {
        if (Array.isArray(value)) {
          this.setDataValue("applicablePortIds", JSON.stringify(value));
        } else {
          this.setDataValue("applicablePortIds", JSON.stringify(value || []));
        }
      },
    },
    status: {
      type: DataTypes.ENUM("拟备案", "已准入", "暂停"),
      allowNull: false,
      defaultValue: "拟备案",
    },
    suspensionReason: { type: DataTypes.TEXT },
    suspensionDate: { type: DataTypes.DATEONLY },
    description: { type: DataTypes.TEXT },
  },
  { tableName: "fruit_categories", comment: "准入水果品类表" },
);

const ImportRecord = sequelize.define(
  "ImportRecord",
  {
    id: { type: DataTypes.INTEGER, primaryKey: true, autoIncrement: true },
    portId: { type: DataTypes.INTEGER, allowNull: false },
    categoryId: { type: DataTypes.INTEGER, allowNull: false },
    yearMonth: {
      type: DataTypes.STRING(7),
      allowNull: false,
      validate: { is: /^\d{4}-\d{2}$/ },
    },
    quantity: {
      type: DataTypes.DECIMAL(15, 2),
      allowNull: false,
      defaultValue: 0,
    },
    value: {
      type: DataTypes.DECIMAL(18, 2),
      allowNull: false,
      defaultValue: 0,
    },
    batchCount: { type: DataTypes.INTEGER, defaultValue: 0 },
    remarks: { type: DataTypes.TEXT },
  },
  {
    tableName: "import_records",
    comment: "进口记录表（按月统计）",
    indexes: [
      { fields: ["port_id", "category_id", "year_month"], unique: true },
      { fields: ["year_month"] },
    ],
  },
);

const Policy = sequelize.define(
  "Policy",
  {
    id: { type: DataTypes.INTEGER, primaryKey: true, autoIncrement: true },
    name: { type: DataTypes.STRING(200), allowNull: false },
    type: {
      type: DataTypes.ENUM(
        "暂停进口",
        "限制进口",
        "加强检疫",
        "恢复进口",
        "临时管控",
        "其他",
      ),
      allowNull: false,
      defaultValue: "其他",
    },
    documentNumber: { type: DataTypes.STRING(100) },
    description: { type: DataTypes.TEXT },
    effectiveDate: { type: DataTypes.DATEONLY, allowNull: false },
    expiryDate: { type: DataTypes.DATEONLY },
    status: {
      type: DataTypes.ENUM("生效中", "已到期", "已撤销"),
      allowNull: false,
      defaultValue: "生效中",
    },
    revokedDate: { type: DataTypes.DATEONLY },
    impactLevel: { type: DataTypes.ENUM("高", "中", "低"), defaultValue: "中" },
  },
  { tableName: "policies", comment: "专项政策表" },
);

const PolicyPort = sequelize.define(
  "PolicyPort",
  {
    id: { type: DataTypes.INTEGER, primaryKey: true, autoIncrement: true },
    policyId: { type: DataTypes.INTEGER, allowNull: false },
    portId: { type: DataTypes.INTEGER, allowNull: false },
  },
  {
    tableName: "policy_ports",
    comment: "政策-口岸关联表",
    indexes: [{ fields: ["policy_id", "port_id"], unique: true }],
  },
);

const PolicyCategory = sequelize.define(
  "PolicyCategory",
  {
    id: { type: DataTypes.INTEGER, primaryKey: true, autoIncrement: true },
    policyId: { type: DataTypes.INTEGER, allowNull: false },
    categoryId: { type: DataTypes.INTEGER, allowNull: false },
  },
  {
    tableName: "policy_categories",
    comment: "政策-品类关联表",
    indexes: [{ fields: ["policy_id", "category_id"], unique: true }],
  },
);

const ImportRecordPolicy = sequelize.define(
  "ImportRecordPolicy",
  {
    id: { type: DataTypes.INTEGER, primaryKey: true, autoIncrement: true },
    importRecordId: { type: DataTypes.INTEGER, allowNull: false },
    policyId: { type: DataTypes.INTEGER, allowNull: false },
    matchedAt: { type: DataTypes.DATE, defaultValue: DataTypes.NOW },
  },
  {
    tableName: "import_record_policies",
    comment: "进口记录-政策命中关联表",
    indexes: [
      { fields: ["import_record_id", "policy_id"], unique: true },
      { fields: ["policy_id"] },
    ],
  },
);

const CategoryStatusHistory = sequelize.define(
  "CategoryStatusHistory",
  {
    id: { type: DataTypes.INTEGER, primaryKey: true, autoIncrement: true },
    categoryId: { type: DataTypes.INTEGER, allowNull: false },
    status: {
      type: DataTypes.ENUM("拟备案", "已准入", "暂停"),
      allowNull: false,
    },
    effectiveDate: { type: DataTypes.DATEONLY, allowNull: false },
    endDate: { type: DataTypes.DATEONLY },
    reason: { type: DataTypes.TEXT },
    remarks: { type: DataTypes.TEXT },
    sourcePolicyId: { type: DataTypes.INTEGER },
  },
  {
    tableName: "category_status_histories",
    comment: "品类状态变更历史表",
    indexes: [
      { fields: ["category_id", "effective_date"] },
      { fields: ["effective_date"] },
    ],
  },
);

ImportRecord.belongsTo(Port, { foreignKey: "portId", as: "port" });
ImportRecord.belongsTo(FruitCategory, {
  foreignKey: "categoryId",
  as: "category",
});
Port.hasMany(ImportRecord, { foreignKey: "portId" });
FruitCategory.hasMany(ImportRecord, { foreignKey: "categoryId" });

Policy.belongsToMany(Port, {
  through: PolicyPort,
  foreignKey: "policyId",
  as: "ports",
});
Port.belongsToMany(Policy, {
  through: PolicyPort,
  foreignKey: "portId",
  as: "policies",
});

Policy.belongsToMany(FruitCategory, {
  through: PolicyCategory,
  foreignKey: "policyId",
  as: "categories",
});
FruitCategory.belongsToMany(Policy, {
  through: PolicyCategory,
  foreignKey: "categoryId",
  as: "policies",
});

ImportRecord.belongsToMany(Policy, {
  through: ImportRecordPolicy,
  foreignKey: "importRecordId",
  as: "matchedPolicies",
});
Policy.belongsToMany(ImportRecord, {
  through: ImportRecordPolicy,
  foreignKey: "policyId",
  as: "importRecords",
});

FruitCategory.hasMany(CategoryStatusHistory, {
  foreignKey: "categoryId",
  as: "statusHistories",
});
CategoryStatusHistory.belongsTo(FruitCategory, {
  foreignKey: "categoryId",
  as: "category",
});
CategoryStatusHistory.belongsTo(Policy, {
  foreignKey: "sourcePolicyId",
  as: "sourcePolicy",
});

module.exports = {
  sequelize,
  Port,
  FruitCategory,
  ImportRecord,
  Policy,
  PolicyPort,
  PolicyCategory,
  ImportRecordPolicy,
  CategoryStatusHistory,
};
