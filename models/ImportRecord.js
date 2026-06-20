const { DataTypes, Op } = require('sequelize');
const sequelize = require('../config/database');
const FruitCategory = require('./FruitCategory');
const Port = require('./Port');

const ImportRecord = sequelize.define('ImportRecord', {
  id: {
    type: DataTypes.INTEGER,
    primaryKey: true,
    autoIncrement: true
  },
  portId: {
    type: DataTypes.INTEGER,
    allowNull: false,
    references: {
      model: Port,
      key: 'id'
    },
    comment: '口岸ID'
  },
  categoryId: {
    type: DataTypes.INTEGER,
    allowNull: false,
    references: {
      model: FruitCategory,
      key: 'id'
    },
    comment: '水果品类ID'
  },
  yearMonth: {
    type: DataTypes.STRING(7),
    allowNull: false,
    comment: '年月，格式：YYYY-MM',
    validate: {
      is: /^\d{4}-\d{2}$/
    }
  },
  quantity: {
    type: DataTypes.DECIMAL(15, 2),
    allowNull: false,
    defaultValue: 0,
    comment: '进口量（吨）'
  },
  value: {
    type: DataTypes.DECIMAL(18, 2),
    allowNull: false,
    defaultValue: 0,
    comment: '货值（万元人民币）'
  },
  batchCount: {
    type: DataTypes.INTEGER,
    defaultValue: 0,
    comment: '批次数量'
  },
  remarks: {
    type: DataTypes.TEXT,
    comment: '备注'
  }
}, {
  tableName: 'import_records',
  comment: '进口记录表（按月统计）',
  indexes: [
    {
      fields: ['port_id', 'category_id', 'year_month'],
      unique: true
    },
    {
      fields: ['year_month']
    }
  ]
});

ImportRecord.belongsTo(Port, { foreignKey: 'portId', as: 'port' });
ImportRecord.belongsTo(FruitCategory, { foreignKey: 'categoryId', as: 'category' });
Port.hasMany(ImportRecord, { foreignKey: 'portId' });
FruitCategory.hasMany(ImportRecord, { foreignKey: 'categoryId' });

module.exports = ImportRecord;
