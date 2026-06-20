const { DataTypes } = require('sequelize');
const sequelize = require('../config/database');

const FruitCategory = sequelize.define('FruitCategory', {
  id: {
    type: DataTypes.INTEGER,
    primaryKey: true,
    autoIncrement: true
  },
  name: {
    type: DataTypes.STRING(100),
    allowNull: false,
    comment: '水果品类名称（中文）'
  },
  scientificName: {
    type: DataTypes.STRING(200),
    comment: '学名/拉丁名'
  },
  sourceCountry: {
    type: DataTypes.STRING(100),
    allowNull: false,
    comment: '来源国家/地区'
  },
  customsPolicy: {
    type: DataTypes.TEXT,
    comment: '海关专项政策'
  },
  firstApprovalDate: {
    type: DataTypes.DATEONLY,
    comment: '首次准入日期（YYYY-MM-DD）'
  },
  applicablePortIds: {
    type: DataTypes.TEXT,
    allowNull: false,
    comment: '适用口岸范围，口岸ID数组JSON',
    get() {
      const rawValue = this.getDataValue('applicablePortIds');
      if (typeof rawValue === 'string') {
        try {
          return JSON.parse(rawValue);
        } catch (e) {
          return [];
        }
      }
      return rawValue || [];
    },
    set(value) {
      if (Array.isArray(value)) {
        this.setDataValue('applicablePortIds', JSON.stringify(value));
      } else {
        this.setDataValue('applicablePortIds', JSON.stringify(value || []));
      }
    }
  },
  status: {
    type: DataTypes.ENUM('拟备案', '已准入', '暂停'),
    allowNull: false,
    defaultValue: '拟备案',
    comment: '状态：拟备案/已准入/暂停'
  },
  suspensionReason: {
    type: DataTypes.TEXT,
    comment: '暂停原因（状态为暂停时填写）'
  },
  suspensionDate: {
    type: DataTypes.DATEONLY,
    comment: '暂停日期'
  },
  description: {
    type: DataTypes.TEXT,
    comment: '备注说明'
  }
}, {
  tableName: 'fruit_categories',
  comment: '准入水果品类表'
});

module.exports = FruitCategory;
